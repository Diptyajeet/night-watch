import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NightWatchStack } from '../stack.ts';

let apps: string;
let template: Template;
const build = (limitCopies: boolean) =>
  Template.fromStack(new NightWatchStack(new App(), 'Test', { apps, alertEmail: 'owner@example.com', limitCopies, settingsVersion: '1' }));

beforeAll(() => {
  apps = mkdtempSync(path.join(tmpdir(), 'nw-'));
  for (const name of ['api', 'checker', 'worker']) {
    mkdirSync(path.join(apps, name, 'dist'), { recursive: true });
    writeFileSync(path.join(apps, name, 'dist/lambda.mjs'), '');
  }
  template = build(false);
});
afterAll(() => rmSync(apps, { recursive: true, force: true }));

describe('what is on AWS', () => {
  it('has nothing with a fixed monthly price', () => {
    // Each of these is free, or is paid for by use only.
    const allowed = [
      'AWS::Budgets::Budget', 'AWS::IAM::Policy', 'AWS::IAM::Role', 'AWS::Lambda::EventInvokeConfig', 'AWS::Lambda::EventSourceMapping',
      'AWS::Lambda::Function', 'AWS::Lambda::Permission', 'AWS::Lambda::Url', 'AWS::Logs::LogGroup', 'AWS::SQS::Queue', 'AWS::SQS::QueuePolicy',
      'AWS::Scheduler::Schedule',
    ];
    const used = Object.values(template.toJSON().Resources as Record<string, { Type: string; Properties?: Record<string, unknown> }>);
    expect([...new Set(used.map((r) => r.Type))].filter((type) => !allowed.includes(type))).toEqual([]);
    for (const { Type, Properties = {} } of used)
      if (Type === 'AWS::Lambda::Function') {
        expect(Properties).not.toHaveProperty('VpcConfig');
        expect(Properties).not.toHaveProperty('SnapStart');
      }
    // Copies kept warm all month would cost money.
    template.resourceCountIs('AWS::Lambda::Version', 0);
  });

  it('reads one queue, with long polling, and never the dead-letter queue', () => {
    template.resourceCountIs('AWS::Lambda::EventSourceMapping', 1);
    const queues = template.findResources('AWS::SQS::Queue');
    const main = Object.keys(queues).find((id) => queues[id]!.Properties.RedrivePolicy)!;
    expect(queues[main]!.Properties).toMatchObject({ ReceiveMessageWaitTimeSeconds: 20, VisibilityTimeout: 180, RedrivePolicy: { maxReceiveCount: 5 } });
    template.hasResourceProperties('AWS::Lambda::EventSourceMapping', { EventSourceArn: { 'Fn::GetAtt': [main, 'Arn'] }, FunctionResponseTypes: ['ReportBatchItemFailures'] });
  });

  it('keeps logs for 7 days and warns at 1 US dollar', () => {
    const logs = Object.values(template.findResources('AWS::Logs::LogGroup'));
    expect(logs.map((l) => l.Properties.RetentionInDays)).toEqual([7, 7, 7]);
    template.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: { BudgetLimit: { Amount: 1, Unit: 'USD' }, TimeUnit: 'MONTHLY' },
      NotificationsWithSubscribers: [Match.objectLike({ Subscribers: [{ SubscriptionType: 'EMAIL', Address: 'owner@example.com' }] })],
    });
  });

  it('starts the checker every 5 minutes and the daily job once a night', () => {
    template.hasResourceProperties('AWS::Scheduler::Schedule', { ScheduleExpression: 'cron(*/5 * * * ? *)' });
    template.hasResourceProperties('AWS::Scheduler::Schedule', { ScheduleExpression: 'cron(30 1 * * ? *)', ScheduleExpressionTimezone: 'Asia/Kolkata', Target: Match.objectLike({ Input: '{"kind":"daily"}' }) });
  });

  it('opens only the API to the internet, with both permissions AWS asks for', () => {
    const open = Object.values(template.findResources('AWS::Lambda::Permission')).map((p) => p.Properties);
    expect(open.map((p) => p.Action).sort()).toEqual(['lambda:InvokeFunction', 'lambda:InvokeFunctionUrl']);
    for (const p of open) expect(p.FunctionUrlAuthType === 'NONE' || p.InvokedViaFunctionUrl === true).toBe(true);
    template.resourceCountIs('AWS::Lambda::Url', 1);
  });

  it('puts no secret in plain environment variables, and gives no role a wildcard over everything', () => {
    for (const fn of Object.values(template.findResources('AWS::Lambda::Function')))
      expect(Object.keys(fn.Properties.Environment.Variables).sort()).toEqual(['DEAD_QUEUE_URL', 'NODE_ENV', 'QUEUE_URL', 'SETTINGS_VERSION', 'SSM_PATH']);
    for (const policy of Object.values(template.findResources('AWS::IAM::Policy')))
      for (const s of policy.Properties.PolicyDocument.Statement) {
        expect(s.Resource).not.toBe('*');
        expect([s.Action].flat().some((a: string) => a.includes('*'))).toBe(false);
      }
  });

  it('caps the copies of each Lambda only when asked', () => {
    const caps = (t: Template) => Object.values(t.findResources('AWS::Lambda::Function')).map((f) => f.Properties.ReservedConcurrentExecutions).sort();
    expect(caps(template)).toEqual([undefined, undefined, undefined]);
    expect(caps(build(true))).toEqual([3, 3, 5]);
  });
});
