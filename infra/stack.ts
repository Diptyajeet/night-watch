import path from 'node:path';
import { CfnOutput, Duration, RemovalPolicy, Stack, TimeZone, type StackProps } from 'aws-cdk-lib';
import { CfnBudget } from 'aws-cdk-lib/aws-budgets';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Code, Function as Lambda, FunctionUrlAuthType, Runtime } from 'aws-cdk-lib/aws-lambda';
import { SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { Schedule, ScheduleExpression, ScheduleTargetInput } from 'aws-cdk-lib/aws-scheduler';
import { LambdaInvoke } from 'aws-cdk-lib/aws-scheduler-targets';
import { Queue, QueueEncryption } from 'aws-cdk-lib/aws-sqs';
import type { Construct } from 'constructs';
import { SSM_PATH } from './settings.ts';

export interface NightWatchProps extends StackProps {
  /** The folder that holds api/dist, checker/dist and worker/dist. */
  apps: string;
  alertEmail: string;
  /** Keeps back a few of the account's Lambda copies for each function. New accounts may have too few to allow it. */
  limitCopies: boolean;
  /** Changes when .env.aws does, so that deploying restarts the Lambdas and they read the new settings. */
  settingsVersion: string;
}

const WORKER_SECONDS = 30;

/** Everything Night Watch has on AWS. Nothing here has a fixed monthly price; test/stack.test.ts checks that. */
export class NightWatchStack extends Stack {
  constructor(scope: Construct, id: string, props: NightWatchProps) {
    super(scope, id, props);

    const dead = new Queue(this, 'DeadQueue', { retentionPeriod: Duration.days(14), encryption: QueueEncryption.SQS_MANAGED, enforceSSL: true });
    const queue = new Queue(this, 'Queue', {
      receiveMessageWaitTime: Duration.seconds(20), // Long polling: fewer paid requests while idle.
      visibilityTimeout: Duration.seconds(6 * WORKER_SECONDS), // AWS asks for at least six times the worker's limit.
      deadLetterQueue: { queue: dead, maxReceiveCount: 5 },
      encryption: QueueEncryption.SQS_MANAGED,
      enforceSSL: true,
    });

    const lambda = (name: string, options: { memorySize: number; timeout: Duration; copies: number }) => {
      const fn = new Lambda(this, name, {
        runtime: Runtime.NODEJS_24_X,
        handler: 'lambda.handler',
        code: Code.fromAsset(path.join(props.apps, name.toLowerCase(), 'dist')),
        memorySize: options.memorySize,
        timeout: options.timeout,
        ...(props.limitCopies ? { reservedConcurrentExecutions: options.copies } : {}),
        logGroup: new LogGroup(this, `${name}Logs`, { retention: RetentionDays.ONE_WEEK, removalPolicy: RemovalPolicy.DESTROY }),
        environment: { NODE_ENV: 'production', SSM_PATH, QUEUE_URL: queue.queueUrl, DEAD_QUEUE_URL: dead.queueUrl, SETTINGS_VERSION: props.settingsVersion },
      });
      fn.addToRolePolicy(
        new PolicyStatement({ actions: ['ssm:GetParametersByPath'], resources: [this.formatArn({ service: 'ssm', resource: 'parameter', resourceName: SSM_PATH.slice(1) })] }),
      );
      queue.grantSendMessages(fn);
      return fn;
    };

    // A sleeping site may use three tries of two minutes, with a minute between them.
    const checker = lambda('Checker', { memorySize: 256, timeout: Duration.minutes(10), copies: 3 });
    const worker = lambda('Worker', { memorySize: 256, timeout: Duration.seconds(WORKER_SECONDS), copies: 3 });
    const api = lambda('Api', { memorySize: 512, timeout: Duration.seconds(15), copies: 5 });

    // Only the main queue has a reader. A reader on the dead-letter queue would cost requests all day.
    worker.addEventSource(new SqsEventSource(queue, { batchSize: 10, maxConcurrency: 2, reportBatchItemFailures: true }));
    dead.grant(api, 'sqs:GetQueueAttributes');

    // The next run comes in five minutes, so a failed start is not worth repeating.
    checker.configureAsyncInvoke({ retryAttempts: 0, maxEventAge: Duration.minutes(5) });
    new Schedule(this, 'EveryFiveMinutes', {
      schedule: ScheduleExpression.cron({ minute: '*/5' }),
      target: new LambdaInvoke(checker, { retryAttempts: 0, maxEventAge: Duration.minutes(4) }),
    });
    new Schedule(this, 'EveryNight', {
      schedule: ScheduleExpression.cron({ minute: '30', hour: '1', timeZone: TimeZone.ASIA_KOLKATA }),
      target: new LambdaInvoke(worker, { input: ScheduleTargetInput.fromObject({ kind: 'daily' }), retryAttempts: 3 }),
    });

    // Open to everyone: other sites post errors here. Every other route asks for the owner's session.
    const url = api.addFunctionUrl({ authType: FunctionUrlAuthType.NONE });
    new CfnOutput(this, 'ApiUrl', { value: url.url });

    // This only warns. It does not stop spending.
    new CfnBudget(this, 'OneDollar', {
      budget: { budgetType: 'COST', timeUnit: 'MONTHLY', budgetLimit: { amount: 1, unit: 'USD' } },
      notificationsWithSubscribers: [
        {
          notification: { notificationType: 'ACTUAL', comparisonOperator: 'GREATER_THAN', threshold: 100, thresholdType: 'PERCENTAGE' },
          subscribers: [{ subscriptionType: 'EMAIL', address: props.alertEmail }],
        },
      ],
    });
  }
}
