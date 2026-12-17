// Runs the app's own write functions against the rules, so a client that falls out of step
// with them fails here. Only the Firebase handle and sign-in are stand-ins.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, type Firestore } from 'firebase/firestore';
import { block, reportUser, requestConnection, respondConnection, searchDirectory, sendMessage, setReveal } from '../src/lib/connect';
import { addReply, createPost, setUpvote } from '../src/lib/forum';
import { hostEvent, rsvp } from '../src/lib/events';
import { reauthenticateWithCredential } from 'firebase/auth';
import { deleteMyAccount, loadProfile, reportTranslation } from '../src/lib/account';

const session = vi.hoisted(() => ({ db: null as unknown, uid: '' }));
vi.mock('../src/lib/firebase', () => ({ fb: () => ({ db: session.db, auth: { currentUser: {
  uid: session.uid, email: `${session.uid}@example.com`, providerData: [{ providerId: 'password' }],
  getIdTokenResult: async () => ({ authTime: new Date().toISOString() }),
} } }) }));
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
      await setDoc(doc(f, `users/${uid}`), { language: 'en' });
      await setDoc(doc(f, `users/${uid}/private/profile`), { displayName: uid, role });
      await setDoc(doc(f, `publicProfiles/${uid}`), { displayName: uid, role });
      await setDoc(doc(f, `directory/${uid}`), { role });
    }
    await setDoc(doc(f, 'roles/ana'), { host: true });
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
    signIn('ana');
    await reportUser('ben', 'other', 'note');
    signIn('ana');
    await reportTranslation('ana', '/guide', 'wrong word', 'ar');
  });
  it('connects and chats', async () => {
    await chat();
    expect(await messages()).toEqual(['ana', 'ben']);
  });
  it('empties my posts and replies and removes my RSVPs, saves and stamp ids', async () => {
    signIn('ben');
    const other = await createPost({ displayName: 'ben', topic: 'housing', emirate: 'dubai', language: 'en', title: 'Where to start?', body: 'Ask here.' });
    signIn('ana');
    const mine = await createPost({ displayName: 'ana', topic: 'housing', emirate: 'dubai', language: 'en', title: 'Another question', body: 'Ask here too.' });
    await addReply(other.id, 'ana', 'My reply');
    await seed(async (f) => {
      await setDoc(doc(f, 'events/e1'), { hostUid: 'ben', hidden: false });
      await setDoc(doc(f, 'events/e1/rsvps/ana'), { status: 'going' });
      await setDoc(doc(f, 'content/events/items/g1'), { title: 'Guide event' });
      await setDoc(doc(f, 'content/events/items/g1/rsvps/ana'), { status: 'going' });
      await setDoc(doc(f, `users/ana/saves/${other.id}`), { at: new Date() });
    });
    await deleteMyAccount('secret1');
    await seed(async (f) => {
      expect((await getDoc(doc(f, `forumPosts/${mine.id}`))).data()).toMatchObject({ deleted: true, title: '', body: '', displayName: '' });
      const replies = await getDocs(collection(f, `forumPosts/${other.id}/replies`));
      expect(replies.docs.map((d) => d.data())).toEqual([expect.objectContaining({ deleted: true, body: '', displayName: '' })]);
      expect((await getDoc(doc(f, 'limits/ana'))).data()).toMatchObject({ lastPostId: '', lastReplyId: '' });
    });
    for (const path of ['events/e1/rsvps/ana', 'content/events/items/g1/rsvps/ana', `users/ana/saves/${other.id}`]) {
      expect(await read(path)).toBe(false);
    }
  });
  const kept = async () => {
    expect(await messages()).toEqual(['ana', 'ben']);
    expect(await read('connections/ana_ben')).toBe(true);
  };
  it('keeps what I sent for the other person, until they leave too', async () => {
    await chat();
    await deleteMyAccount('secret1');
    await kept();
    expect(await read('connections/ana_ben/contact/ben')).toBe(true);
    expect(await read('users/ana/private/profile')).toBe(false);
    expect(await read('directory/ana')).toBe(false);
    signIn('ben');
    await deleteMyAccount('secret1');
    expect(await messages()).toEqual([]);
    expect(await read('connections/ana_ben')).toBe(false);
    expect(await read('connections/ana_ben/contact/ben')).toBe(false);
  });
  it('removes nothing when the password is wrong, even just after signing in', async () => {
    await chat();
    vi.mocked(reauthenticateWithCredential).mockRejectedValueOnce(new Error('wrong password'));
    await expect(deleteMyAccount('wrong-password')).rejects.toThrow('wrong password');
    await kept();
    expect(await read('users/ana/private/profile')).toBe(true);
  });
  it('still clears everything when both had blocked each other', async () => {
    await chat();
    signIn('ben');
    await block('ben', 'ana');
    signIn('ana');
    await block('ana', 'ben');
    await deleteMyAccount('secret1');
    await kept();
    signIn('ben');
    await deleteMyAccount('secret1');
    expect(await messages()).toEqual([]);
    expect(await read('connections/ana_ben')).toBe(false);
  });
  it.each([['ana', true], ['ben', false]])('a request from ana, after %s deletes their account, stays: %s', async (leaver, stays) => {
    signIn('ana');
    await requestConnection('ben', 'Hello, happy to help.');
    signIn(leaver);
    await deleteMyAccount('secret1');
    expect(await read('connections/ana_ben')).toBe(stays);
  });
  it('quotes one of their messages in a report', async () => {
    await chat();
    let messageId = '';
    await seed(async (f) => {
      messageId = (await getDocs(collection(f, 'chats/ana_ben/messages'))).docs.find((d) => d.data().from === 'ana')!.id;
    });
    signIn('ben');
    await reportUser('ana', 'harassment', '', 'ana_ben', 'user', { messageId, quote: 'Any time' });
    await seed(async (f) => { expect((await getDocs(collection(f, 'reports'))).docs[0].data().quote).toBe('Any time'); });
  });
  it('removes my upvotes and RSVPs, on hidden things too', async () => {
    signIn('ben');
    const post = () => createPost({ displayName: 'ben', topic: 'housing', emirate: 'dubai', language: 'en', title: 'Where to start?', body: 'Ask here.' });
    const tagged = await post();
    const older = { id: 'older' };
    await seed(async (f) => {
      await setDoc(doc(f, 'forumPosts/older'), { authorUid: 'ben', hidden: false, deleted: false });
      await setDoc(doc(f, 'events/e1'), { hostUid: 'ben', hidden: false, status: 'scheduled' });
      await setDoc(doc(f, `forumPosts/${older.id}/votes/ana`), { at: new Date() });
      await setDoc(doc(f, `forumPosts/${older.id}`), { upvotes: 1 }, { merge: true });
    });
    signIn('ana');
    await setUpvote(tagged.id, true);
    await rsvp('e1', 'going');
    await seed(async (f) => {
      await setDoc(doc(f, `forumPosts/${tagged.id}`), { hidden: true }, { merge: true });
      await setDoc(doc(f, 'events/e1'), { hidden: true }, { merge: true });
    });
    await deleteMyAccount('secret1');
    for (const path of [`forumPosts/${tagged.id}/votes/ana`, `forumPosts/${older.id}/votes/ana`, 'events/e1/rsvps/ana']) {
      expect(await read(path)).toBe(false);
    }
    await seed(async (f) => {
      for (const id of [tagged.id, older.id]) expect((await getDoc(doc(f, `forumPosts/${id}`))).data()!.upvotes).toBe(0);
    });
  });
  it('leaves people who blocked me out of the directory', async () => {
    signIn('ana');
    expect((await searchDirectory({}, [])).items.map((p) => p.uid)).toEqual(['ben']);
    await seed((f) => setDoc(doc(f, 'blocks/ben/blocked/ana'), { uid: 'ana' }));
    expect((await searchDirectory({}, [])).items).toEqual([]);
  });
  it('adds an older profile to the directory at sign-in', async () => {
    signIn('ana');
    await seed((f) => deleteDoc(doc(f, 'directory/ana')));
    await loadProfile('ana');
    expect(await read('directory/ana')).toBe(true);
  });
});
