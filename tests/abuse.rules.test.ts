// Things one user must not be able to do to another. Each refusal has an allowed twin next to it.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where, writeBatch, type Firestore,
} from 'firebase/firestore';

let env: RulesTestEnvironment;
const as = (uid: string) => env.authenticatedContext(uid, { email_verified: true }).firestore();
const seed = (fn: (f: Firestore) => Promise<unknown>) => env.withSecurityRulesDisabled(async (c) => { await fn(c.firestore()); });

const post = (over: Record<string, unknown> = {}) => ({
  authorUid: 'mal', displayName: 'Mal', topic: 'housing', emirate: 'dubai', language: 'en', title: 'Hello there', body: 'Body',
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(), hidden: false, deleted: false, isSample: false, upvotes: 0, ...over,
});
const reply = (over: Record<string, unknown> = {}) => ({
  authorUid: 'mal', displayName: 'Mal', body: 'A reply', createdAt: serverTimestamp(), deleted: false, isSample: false, ...over,
});
function addPost(f: Firestore, id: string, over: Record<string, unknown> = {}) {
  const b = writeBatch(f);
  b.set(doc(f, 'limits/mal'), { lastPostAt: serverTimestamp(), lastPostId: id }, { merge: true });
  b.set(doc(f, `forumPosts/${id}`), post(over));
  return b.commit();
}
function addReply(f: Firestore, pid: string, over: Record<string, unknown> = {}) {
  const b = writeBatch(f);
  b.set(doc(f, 'limits/mal'), { lastReplyAt: serverTimestamp(), lastReplyId: `${pid}/r` }, { merge: true });
  b.set(doc(f, `forumPosts/${pid}/replies/r`), reply(over));
  return b.commit();
}

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-nextora', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
});
afterAll(async () => env?.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed(async (f) => {
    for (const u of ['mal', 'vic', 'host']) await setDoc(doc(f, `users/${u}`), { language: 'en' });
    await setDoc(doc(f, 'publicProfiles/mal'), { displayName: 'Mal' });
  });
});

describe('rate limits', () => {
  it('one stamp covers one write', async () => {
    const f = as('mal');
    const b = writeBatch(f);
    b.set(doc(f, 'limits/mal'), { lastPostAt: serverTimestamp(), lastPostId: 'a' });
    b.set(doc(f, 'forumPosts/a'), post());
    b.set(doc(f, 'forumPosts/b'), post());
    await assertFails(b.commit());
    await assertSucceeds(addPost(f, 'a'));
  });
  it('the timer cannot be reset by deleting or overwriting the limits doc', async () => {
    const f = as('mal');
    await assertSucceeds(addPost(f, 'a'));
    await assertFails(deleteDoc(doc(f, 'limits/mal')));
    await assertFails(setDoc(doc(f, 'limits/mal'), {}));
    await assertFails(setDoc(doc(f, 'limits/mal'), { lastReplyAt: serverTimestamp() }));
    await assertFails(addPost(f, 'b'));
  });
});

describe('nobody can erase the other person\'s copy of a conversation', () => {
  beforeEach(async () => {
    await seed(async (f) => {
      await setDoc(doc(f, 'connections/mal_vic'), { members: ['mal', 'vic'], from: 'mal', to: 'vic', status: 'connected', reveal: {} });
      await setDoc(doc(f, 'connections/mal_vic/contact/vic'), { text: 'vic' });
      await setDoc(doc(f, 'connections/mal_vic/contact/mal'), { text: 'mal' });
      await setDoc(doc(f, 'chats/mal_vic/messages/m1'), { from: 'mal', text: 'abuse' });
      await setDoc(doc(f, 'chats/mal_vic/messages/m2'), { from: 'vic', text: 'stop' });
    });
  });
  const blockMal = () => seed((f) => setDoc(doc(f, 'blocks/vic/blocked/mal'), { uid: 'mal' }));

  it('refuses the blocked member', async () => {
    await blockMal();
    const f = as('mal');
    await assertFails(deleteDoc(doc(f, 'chats/mal_vic/messages/m1')));
    await assertFails(deleteDoc(doc(f, 'chats/mal_vic/messages/m2')));
    await assertFails(deleteDoc(doc(f, 'connections/mal_vic/contact/vic')));
    await assertFails(deleteDoc(doc(f, 'connections/mal_vic')));
    await assertSucceeds(deleteDoc(doc(f, 'connections/mal_vic/contact/mal')));
  });
  it.each([['vic', true], ['mal', false]])('refuses %s while the other has an account (blocked: %s)', async (uid, blocked) => {
    if (blocked) await blockMal();
    const f = as(uid);
    await assertFails(deleteDoc(doc(f, 'chats/mal_vic/messages/m1')));
    await assertFails(deleteDoc(doc(f, 'chats/mal_vic/messages/m2')));
    await assertFails(deleteDoc(doc(f, 'connections/mal_vic')));
  });
  it('lets the one who stayed clear it once the other has left', async () => {
    await blockMal();
    await seed((f) => deleteDoc(doc(f, 'users/mal')));
    const f = as('vic');
    await assertSucceeds(deleteDoc(doc(f, 'chats/mal_vic/messages/m1')));
    await assertSucceeds(deleteDoc(doc(f, 'connections/mal_vic/contact/mal')));
    await assertSucceeds(deleteDoc(doc(f, 'connections/mal_vic')));
  });
});

describe('hidden content', () => {
  beforeEach(async () => {
    await seed(async (f) => {
      await setDoc(doc(f, 'roles/mod'), { role: 'moderator' });
      await setDoc(doc(f, 'events/h'), { hostUid: 'host', hidden: true });
      await setDoc(doc(f, 'events/v'), { hostUid: 'host', hidden: false });
      await setDoc(doc(f, 'forumPosts/h'), { authorUid: 'host', hidden: true, deleted: false });
      await setDoc(doc(f, 'forumPosts/h/replies/old'), { authorUid: 'host', body: 'x' });
      await setDoc(doc(f, 'forumPosts/v'), { authorUid: 'host', hidden: false, deleted: false });
    });
  });
  const events = (uid: string) => collection(as(uid), 'events');

  it('keeps hidden events out of lists, except for their host and moderators', async () => {
    await assertFails(getDocs(query(events('mal'), limit(100))));
    const shown = await assertSucceeds(getDocs(query(events('mal'), where('hidden', '==', false), limit(100))));
    expect(shown.docs.map((d) => d.id)).toEqual(['v']);
    await assertSucceeds(getDocs(query(events('host'), where('hostUid', '==', 'host'), limit(100))));
    await assertSucceeds(getDocs(query(events('mod'), limit(100))));
  });
  it('keeps replies under a hidden post to its author and moderators', async () => {
    await assertFails(getDocs(collection(as('mal'), 'forumPosts/h/replies')));
    await assertFails(getDoc(doc(as('mal'), 'forumPosts/h/replies/old')));
    await assertSucceeds(getDocs(collection(as('host'), 'forumPosts/h/replies')));
    await assertSucceeds(getDocs(collection(as('mod'), 'forumPosts/h/replies')));
    await assertSucceeds(getDocs(collection(as('mal'), 'forumPosts/v/replies')));
  });
  it('takes no new replies under a hidden post', async () => {
    await assertFails(addReply(as('mal'), 'h'));
    await assertSucceeds(addReply(as('mal'), 'v'));
  });
});

describe('names', () => {
  it('posts and replies carry the profile name', async () => {
    await seed((f) => setDoc(doc(f, 'forumPosts/v'), { authorUid: 'host', hidden: false, deleted: false }));
    const f = as('mal');
    await assertFails(addPost(f, 'a', { displayName: 'Someone Else' }));
    await assertFails(addReply(f, 'v', { displayName: 'Someone Else' }));
    await assertSucceeds(addPost(f, 'a'));
    await assertSucceeds(addReply(f, 'v'));
  });
  const profile = (uid: string, displayName: string) => setDoc(doc(as(uid), `users/${uid}/private/profile`), {
    displayName, role: 'newcomer', persona: 'justArrived', emirate: 'dubai', neighbourhood: '', interests: [], family: [],
    languages: ['en'], visibility: {}, updatedAt: serverTimestamp(),
  });
  it('refuses staff-like profile names', async () => {
    for (const name of ['NEXTORA Moderator', 'nextora_help', 'Admin', 'Official help']) await assertFails(profile('mal', name));
    for (const name of ['Padmini', 'Sam']) await assertSucceeds(profile('mal', name));
  });
  it('allows them for staff', async () => {
    await seed((f) => setDoc(doc(f, 'roles/mod'), { role: 'moderator' }));
    await assertSucceeds(profile('mod', 'NEXTORA Moderator'));
  });
});
