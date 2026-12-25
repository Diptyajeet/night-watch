import type { CloudFormationClient } from '@aws-sdk/client-cloudformation';
import { DeleteStackCommand, DescribeStackResourcesCommand, DescribeStacksCommand, ListStacksCommand, waitUntilStackDeleteComplete } from '@aws-sdk/client-cloudformation';
import { DeleteBucketCommand, DeleteObjectsCommand, ListObjectVersionsCommand, type S3Client } from '@aws-sdk/client-s3';
import { DeleteParametersCommand, GetParametersByPathCommand, type SSMClient } from '@aws-sdk/client-ssm';
import { SSM_PATH, STACK } from './settings.ts';

const TOOLKIT = 'CDKToolkit';

export interface Clients {
  stacks: CloudFormationClient;
  files: S3Client;
  parameters: SSMClient;
}

/**
 * Removes the stack, the saved settings, and what `cdk bootstrap` made. That last part is shared by
 * every CDK project in the region, so it stays if any other stack is there.
 */
export async function removeAll({ stacks, files, parameters }: Clients, say: (line: string) => void): Promise<void> {
  await deleteStack(stacks, STACK, say);

  let settings = 0;
  for (;;) {
    // Always the first page, because the one before is gone by now.
    const { Parameters = [] } = await parameters.send(new GetParametersByPathCommand({ Path: SSM_PATH }));
    if (!Parameters.length) break;
    await parameters.send(new DeleteParametersCommand({ Names: Parameters.map((p) => p.Name!) }));
    settings += Parameters.length;
  }
  say(`Deleted ${settings} saved settings.`);

  const others: string[] = [];
  let NextToken: string | undefined;
  do {
    const page = await stacks.send(new ListStacksCommand({ NextToken }));
    others.push(...(page.StackSummaries ?? []).filter((s) => s.StackStatus !== 'DELETE_COMPLETE' && s.StackName !== TOOLKIT).map((s) => s.StackName!));
    NextToken = page.NextToken;
  } while (NextToken);
  if (others.length) return say(`Kept ${TOOLKIT}, because other stacks may need it: ${others.join(', ')}`);
  if (!(await exists(stacks, TOOLKIT))) return;

  const { StackResources = [] } = await stacks.send(new DescribeStackResourcesCommand({ StackName: TOOLKIT }));
  const bucket = StackResources.find((r) => r.ResourceType === 'AWS::S3::Bucket')?.PhysicalResourceId;
  await deleteStack(stacks, TOOLKIT, say);
  // CloudFormation leaves this bucket behind on purpose.
  if (bucket) await deleteBucket(files, bucket, say);
}

async function exists(stacks: CloudFormationClient, StackName: string): Promise<boolean> {
  try {
    await stacks.send(new DescribeStacksCommand({ StackName }));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('does not exist')) return false;
    throw error;
  }
}

async function deleteStack(stacks: CloudFormationClient, StackName: string, say: (line: string) => void): Promise<void> {
  if (!(await exists(stacks, StackName))) return say(`${StackName} is not there.`);
  say(`Deleting ${StackName}. This takes a few minutes.`);
  await stacks.send(new DeleteStackCommand({ StackName }));
  await waitUntilStackDeleteComplete({ client: stacks, maxWaitTime: 1800 }, { StackName });
  say(`Deleted ${StackName}.`);
}

async function deleteBucket(files: S3Client, Bucket: string, say: (line: string) => void): Promise<void> {
  try {
    for (;;) {
      const { Versions = [], DeleteMarkers = [] } = await files.send(new ListObjectVersionsCommand({ Bucket }));
      const Objects = [...Versions, ...DeleteMarkers].map(({ Key, VersionId }) => ({ Key: Key!, VersionId }));
      if (!Objects.length) break;
      const { Errors } = await files.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects, Quiet: true } }));
      if (Errors?.length) throw new Error(`Could not empty ${Bucket}: ${Errors[0]!.Message}`);
    }
    await files.send(new DeleteBucketCommand({ Bucket }));
  } catch (error) {
    if (error instanceof Error && error.name === 'NoSuchBucket') return;
    throw error;
  }
  say(`Deleted the bucket ${Bucket}.`);
}
