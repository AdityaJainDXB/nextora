// Runs the app's own write functions against the rules, so a client that falls out of step
// with them fails here. Only the Firebase handle and sign-in are stand-ins.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, setDoc, type Firestore } from 'firebase/firestore';
import { block, reportUser, requestConnection, respondConnection, sendMessage, setReveal } from '../src/lib/connect';
import { addReply, createPost } from '../src/lib/forum';
import { hostEvent } from '../src/lib/events';
import { deleteMyAccount } from '../src/lib/account';

const session = vi.hoisted(() => ({ db: null as unknown, uid: '' }));
vi.mock('../src/lib/firebase', () => ({ fb: () => ({ db: session.db, auth: { currentUser: { uid: session.uid, email: `${session.uid}@example.com` } } }) }));
vi.mock('../src/lib/auth', () => ({ useAuth: () => ({}) }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' }, Share: {} }));
vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('firebase/auth', async (actual) => ({
  ...(await actual<typeof import('firebase/auth')>()), reauthenticateWithCredential: vi.fn(), deleteUser: vi.fn(),
}));

let env: RulesTestEnvironment;
const seed = (fn: (f: Firestore) => Promise<unknown>) => env.withSecurityRulesDisabled(async (c) => { await fn(c.firestore()); });
// The app's own cooldown is in memory, shared by both people here, so move its clock on.
let later = 0;
const realNow = Date.now.bind(Date);
vi.spyOn(Date, 'now').mockImplementation(() => realNow() + later);
function signIn(uid: string) {
  later += 120_000;
  session.uid = uid;
  session.db = env.authenticatedContext(uid, { email_verified: true }).firestore();
}
const read = async (path: string) => {
  let found = false;
  await seed(async (f) => { found = (await getDoc(doc(f, path))).exists(); });
  return found;
};
const messages = async () => {
  let from: string[] = [];
  await seed(async (f) => { from = (await getDocs(collection(f, 'chats/ana_ben/messages'))).docs.map((d) => d.data().from).sort(); });
  return from;
};

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-nextora', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
});
afterAll(async () => env?.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed(async (f) => {
    for (const [uid, role] of [['ana', 'volunteer'], ['ben', 'newcomer']]) {
      await setDoc(doc(f, `users/${uid}/private/profile`), { displayName: uid, role });
      await setDoc(doc(f, `publicProfiles/${uid}`), { displayName: uid, role });
    }
  });
});

async function chat() {
  signIn('ana');
  await requestConnection('ben', 'Hello, happy to help.');
  signIn('ben');
  await respondConnection('ana_ben', true);
  await sendMessage('ana_ben', 'Thank you');
  await setReveal('ana_ben', true, 'ben contact');
  signIn('ana');
  await sendMessage('ana_ben', 'Any time');
}

describe('the app can still write under the rules', () => {
  it('posts, replies, hosts and reports', async () => {
    signIn('ana');
    const post = await createPost({ displayName: 'ana', topic: 'housing', emirate: 'dubai', language: 'en', title: 'Where to start?', body: 'Ask here.' });
    await addReply(post.id, 'ana', 'A first reply');
    const start = new Date(Date.now() + 86400_000);
    await hostEvent({ title: 'Coffee meetup', body: 'A friendly meetup for newcomers.', place: 'Public cafe', emirate: 'dubai', language: 'en', startsAt: start, endsAt: new Date(start.getTime() + 3600_000), capacity: 5 }, 'ana');
    await reportUser('ben', 'other', 'note');
  });
  it('connects and chats', async () => {
    await chat();
    expect(await messages()).toEqual(['ana', 'ben']);
  });
  it('deletes an account and its conversations', async () => {
    await chat();
    await deleteMyAccount('secret1');
    expect(await messages()).toEqual([]);
    expect(await read('connections/ana_ben')).toBe(false);
    expect(await read('users/ana/private/profile')).toBe(false);
  });
  it('deletes a blocked account but leaves the conversation', async () => {
    await chat();
    signIn('ben');
    await block('ben', 'ana');
    signIn('ana');
    await deleteMyAccount('secret1');
    expect(await messages()).toEqual(['ana', 'ben']);
    expect(await read('connections/ana_ben')).toBe(true);
    expect(await read('connections/ana_ben/contact/ben')).toBe(true);
    expect(await read('users/ana/private/profile')).toBe(false);
    expect(await read('publicProfiles/ana')).toBe(false);
  });
  it('blocking back does not stop the first blocker deleting', async () => {
    await chat();
    signIn('ben');
    await block('ben', 'ana');
    signIn('ana');
    await block('ana', 'ben');
    await deleteMyAccount('secret1');
    expect(await messages()).toEqual(['ana', 'ben']);
    signIn('ben');
    await deleteMyAccount('secret1');
    expect(await messages()).toEqual([]);
    expect(await read('connections/ana_ben')).toBe(false);
  });
});
