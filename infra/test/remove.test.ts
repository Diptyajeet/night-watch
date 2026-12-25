import { expect, it } from 'vitest';
import { removeAll, type Clients } from '../remove-all.ts';

/** A pretend AWS that remembers what is left. */
function pretendAws(stackNames: string[], settings: number, files: number) {
  const stacks = new Set(stackNames);
  let left = settings;
  let objects = files;
  let bucket = stacks.has('CDKToolkit');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const send = async (command: any): Promise<unknown> => {
    const { StackName } = command.input;
    switch (command.constructor.name) {
      case 'DescribeStacksCommand':
        if (!stacks.has(StackName)) throw Object.assign(new Error(`Stack with id ${StackName} does not exist`), { name: 'ValidationError' });
        return { Stacks: [{ StackName, StackStatus: 'CREATE_COMPLETE' }] };
      case 'DeleteStackCommand': stacks.delete(StackName); return {};
      case 'ListStacksCommand': return { StackSummaries: [...stacks].map((s) => ({ StackName: s, StackStatus: 'CREATE_COMPLETE' })) };
      case 'DescribeStackResourcesCommand': return { StackResources: [{ ResourceType: 'AWS::S3::Bucket', PhysicalResourceId: 'files' }] };
      case 'GetParametersByPathCommand': return { Parameters: Array.from({ length: Math.min(10, left) }, (_, i) => ({ Name: `/night-watch/${i}` })) };
      case 'DeleteParametersCommand': left -= command.input.Names.length; return {};
      case 'ListObjectVersionsCommand': return { Versions: Array.from({ length: Math.min(1000, objects) }, (_, i) => ({ Key: `${i}`, VersionId: '1' })) };
      case 'DeleteObjectsCommand': objects -= command.input.Delete.Objects.length; return {};
      case 'DeleteBucketCommand':
        if (objects) throw new Error('The bucket is not empty');
        bucket = false;
        return {};
      default: throw new Error(`Unexpected ${command.constructor.name}`);
    }
  };
  const client = { send, config: {} };
  return { clients: { stacks: client, files: client, parameters: client } as unknown as Clients, left: () => ({ stacks: [...stacks], settings: left, objects, bucket }) };
}

it('leaves nothing behind when Night Watch is alone in the region', async () => {
  const aws = pretendAws(['NightWatch', 'CDKToolkit'], 12, 1500);
  await removeAll(aws.clients, () => undefined);
  expect(aws.left()).toEqual({ stacks: [], settings: 0, objects: 0, bucket: false });
});

it('keeps what other projects share, and can be run again', async () => {
  const aws = pretendAws(['NightWatch', 'CDKToolkit', 'SomethingElse'], 7, 3);
  const said: string[] = [];
  await removeAll(aws.clients, () => undefined);
  await removeAll(aws.clients, (line) => said.push(line));
  expect(aws.left()).toEqual({ stacks: ['CDKToolkit', 'SomethingElse'], settings: 0, objects: 3, bucket: true });
  expect(said).toEqual(['NightWatch is not there.', 'Deleted 0 saved settings.', 'Kept CDKToolkit, because other stacks may need it: SomethingElse']);
});
