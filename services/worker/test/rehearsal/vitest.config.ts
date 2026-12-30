// The dress rehearsal alone and whole: twelve days minute by minute, which is too long for the usual suite.
import base from '../../vitest.config.ts';

export default async (): Promise<object> => {
  const usual = await (base as unknown as () => Promise<{ test: object }>)();
  return { ...usual, test: { ...usual.test, include: ['test/rehearsal/*.rehearsal.ts'], provide: { rehearsal: 'whole' } } };
};
