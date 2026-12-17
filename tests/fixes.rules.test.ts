// Access added or removed after the production audit.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, updateDoc, where, writeBatch, type Firestore } from 'firebase/firestore';
import { reservedName, unsafeText } from '../src/shared/matching';

let env: RulesTestEnvironment;
const as = (uid: string) => env.authenticatedContext(uid, { email_verified: true }).firestore();
const seed = (fn: (f: Firestore) => Promise<unknown>) => env.withSecurityRulesDisabled(async (c) => { await fn(c.firestore()); });

const profile = (over: Record<string, unknown> = {}) => ({
  displayName: 'Sam', role: 'newcomer', persona: 'family', emirate: 'dubai', neighbourhood: 'Al Nahda 2',
  interests: ['food'], family: ['kids'], languages: ['en'], visibility: {}, updatedAt: serverTimestamp(), ...over,
});
const save = (uid: string, over: Record<string, unknown>) => setDoc(doc(as(uid), `users/${uid}/private/profile`), profile(over));

function request(from: string, to: string) {
  const f = as(from);
  const cid = [from, to].sort().join('_');
  const b = writeBatch(f);
  b.set(doc(f, 'limits', from), { lastRequestAt: serverTimestamp(), lastRequestId: cid }, { merge: true });
  b.set(doc(f, 'connections', cid), {
    members: [from, to].sort(), from, to, status: 'pending', intro: 'Hello there', reveal: {},
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  return b.commit();
}

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-nextora', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
});
afterAll(async () => env?.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed(async (f) => {
    await setDoc(doc(f, 'roles/mod'), { role: 'moderator' });
    for (const u of ['ana', 'ben', 'cat']) {
      await setDoc(doc(f, `users/${u}`), { language: 'en' });
      await setDoc(doc(f, `publicProfiles/${u}`), { displayName: u });
    }
  });
});

describe('18+ check', () => {
  const list = (uid: string) => getDocs(query(collection(as(uid), 'directory'), limit(10)));
  it('needs the account document written after the age question', async () => {
    await assertFails(list('nobody'));
    await assertFails(request('nobody', 'ben'));
    await assertSucceeds(list('ana'));
    await assertSucceeds(list('mod'));
  });
});

describe('contact details and names', () => {
  const contact = ['050 123 4567', '٠٥٠١٢٣٤٥٦٧', '०५०१२३४५६७', 'a@b.co'];
  const links = ['see bit.ly/abc', 'wa.me/x', 'shop.gg', 'go to tinyurl.com/x', 'site.example/page'];
  it.each([...contact, ...links])('refuses %s in the rules and the app', async (text) => {
    await assertFails(save('ana', { neighbourhood: text.slice(0, 40) }));
    expect(unsafeText(text)).not.toBeNull();
  });
  it('allows ordinary text', async () => {
    for (const text of ['Al Nahda 2', 'Tower 12, floor 3', 'e.g. near the park']) {
      await assertSucceeds(save('ana', { neighbourhood: text }));
      expect(unsafeText(text)).toBeNull();
    }
  });
  it.each(['N3xtora help', 'M0derator', 'Support', 'The Team', 'Staff'])('reserves the name %s', async (name) => {
    await assertFails(save('ana', { displayName: name }));
    expect(reservedName(name)).toBe(true);
  });
  it('allows names that only contain those letters', async () => {
    for (const name of ['Teamur', 'Staffan', 'Officially']) {
      await assertSucceeds(save('ana', { displayName: name }));
      expect(reservedName(name)).toBe(false);
    }
  });
  it('only takes the app\'s own options', async () => {
    await assertFails(save('ana', { interests: ['call me'] }));
    await assertFails(save('ana', { family: ['call me'] }));
    await assertFails(save('ana', { languages: ['0501234567'] }));
    await assertFails(save('ana', { reason: 'wa.me/x' }));
    await assertFails(save('ana', { displayName: '0501234567' }));
  });
});

describe('directory', () => {
  const entry = { role: 'newcomer', emirate: 'dubai', languages: ['en'] };
  const mirror = (uid: string, data: Record<string, unknown>) => setDoc(doc(as(uid), `directory/${uid}`), data);
  beforeEach(() => seed((f) => setDoc(doc(f, 'publicProfiles/ana'), { displayName: 'ana', ...entry })));
  it('holds only what matches your own public profile', async () => {
    await assertSucceeds(mirror('ana', entry));
    await assertFails(mirror('ana', { ...entry, emirate: 'sharjah' }));
    await assertFails(mirror('ana', { ...entry, displayName: 'ana' }));
    await assertFails(setDoc(doc(as('ben'), 'directory/ana'), entry));
  });
  it('lets someone you blocked find an entry but not open your profile', async () => {
    await assertSucceeds(mirror('ana', entry));
    await seed((f) => setDoc(doc(f, 'blocks/ana/blocked/ben'), { uid: 'ben' }));
    await assertSucceeds(getDocs(query(collection(as('ben'), 'directory'), limit(10))));
    await assertFails(getDoc(doc(as('ben'), 'publicProfiles/ana')));
    await assertFails(getDocs(query(collection(as('ben'), 'publicProfiles'), limit(10))));
  });
});

describe('connections and chats', () => {
  const cid = 'ana_ben';
  const connect = (status: string) => seed(async (f) => {
    await setDoc(doc(f, `connections/${cid}`), { members: ['ana', 'ben'], from: 'ana', to: 'ben', status, intro: 'Hello there', reveal: {} });
    await setDoc(doc(f, `chats/${cid}/messages/m1`), { from: 'ana', text: 'hi', at: new Date() });
  });
  const leave = (uid: string) => seed((f) => deleteDoc(doc(f, `users/${uid}`)));
  const message = (uid: string) => deleteDoc(doc(as(uid), `chats/${cid}/messages/m1`));
  const drop = (uid: string) => deleteDoc(doc(as(uid), `connections/${cid}`));
  it('only the two people can read it, moderators included', async () => {
    await connect('connected');
    await assertSucceeds(getDocs(collection(as('ben'), `chats/${cid}/messages`)));
    await assertFails(getDocs(collection(as('mod'), `chats/${cid}/messages`)));
    await assertFails(getDoc(doc(as('mod'), `connections/${cid}`)));
    await assertFails(getDocs(collection(as('cat'), `chats/${cid}/messages`)));
  });
  it.each(['connected', 'blocked'])('nobody can erase a %s chat while the other has an account', async (status) => {
    await connect(status);
    for (const uid of ['ana', 'ben']) {
      await assertFails(message(uid));
      await assertFails(drop(uid));
    }
  });
  it('can be cleared once the other has left, and takes no new messages', async () => {
    await connect('connected');
    await leave('ana');
    const f = as('ben');
    const b = writeBatch(f);
    b.set(doc(f, 'limits/ben'), { lastMessageAt: serverTimestamp(), lastMessageId: `${cid}/m2` }, { merge: true });
    b.set(doc(f, `chats/${cid}/messages/m2`), { from: 'ben', text: 'still there?', at: serverTimestamp() });
    await assertFails(b.commit());
    await assertSucceeds(message('ben'));
    await assertSucceeds(drop('ben'));
  });
  it.each(['pending', 'declined'])('the recipient can drop a %s request but its sender cannot', async (status) => {
    await connect(status);
    await assertFails(drop('ana'));
    await assertSucceeds(drop('ben'));
  });

  const report = (uid: string, extra: Record<string, unknown>) => {
    const f = as(uid);
    const b = writeBatch(f);
    b.set(doc(f, 'limits', uid), { lastReportAt: serverTimestamp(), lastReportId: 'r1' }, { merge: true });
    b.set(doc(f, 'reports/r1'), {
      reporter: uid, targetType: 'user', target: 'ana', reason: 'scam', note: '', contextId: cid, status: 'open',
      assignee: null, createdAt: serverTimestamp(), slaHours: 24, ...extra,
    });
    return b.commit();
  };
  it.each([['m1', 'hi'], ['intro', 'Hello there']])('a report can quote what they really wrote (%s)', async (messageId, quote) => {
    await connect('connected');
    await assertSucceeds(report('ben', { messageId, quote }));
  });
  it('refuses a quote that is made up, their own, or from someone else\'s chat', async () => {
    await connect('connected');
    await assertFails(report('ben', { messageId: 'm1', quote: 'send me money' }));
    await assertFails(report('ben', { messageId: 'intro', quote: 'send me money' }));
    await assertFails(report('ben', { quote: 'hi' }));
    await assertFails(report('ben', { target: 'cat', messageId: 'm1', quote: 'hi' }));
    await assertFails(report('cat', { messageId: 'm1', quote: 'hi' }));
    await assertFails(report('ana', { target: 'ana', messageId: 'm1', quote: 'hi' }));
  });
});

describe('votes and RSVPs', () => {
  it.each(['votes', 'rsvps'])('lets people list only their own %s', async (group) => {
    await seed((f) => setDoc(doc(f, `forumPosts/p1/${group}/ana`), { uid: 'ana' }));
    const mine = (uid: string) => getDocs(query(collectionGroup(as(uid), group), where('uid', '==', 'ana')));
    await assertSucceeds(mine('ana'));
    await assertFails(mine('ben'));
  });
});

describe('leftovers after deletion', () => {
  it('lets people list only their own replies', async () => {
    const mine = (uid: string, author: string) => getDocs(query(collectionGroup(as(uid), 'replies'), where('authorUid', '==', author)));
    await seed((f) => setDoc(doc(f, 'forumPosts/p1/replies/r1'), { authorUid: 'ana', displayName: 'ana', body: 'x', deleted: false }));
    await assertSucceeds(mine('ana', 'ana'));
    await assertFails(mine('ben', 'ana'));
  });
  it('a tombstone can drop the author name but not change it', async () => {
    await seed((f) => setDoc(doc(f, 'forumPosts/p1/replies/r1'), { authorUid: 'ana', displayName: 'ana', body: 'x', deleted: false }));
    const ref = doc(as('ana'), 'forumPosts/p1/replies/r1');
    await assertFails(updateDoc(ref, { deleted: true, body: '', displayName: 'ben' }));
    await assertSucceeds(updateDoc(ref, { deleted: true, body: '', displayName: '' }));
  });
});

describe('translation reports', () => {
  const report = (id: string) => {
    const f = as('ana');
    const b = writeBatch(f);
    b.set(doc(f, 'limits/ana'), { lastTranslationAt: serverTimestamp(), lastTranslationId: id }, { merge: true });
    b.set(doc(f, `translationReports/${id}`), { uid: 'ana', screen: '/x', note: 'n', lang: 'ar', at: serverTimestamp() });
    return b.commit();
  };
  it('are rate limited', async () => {
    await assertSucceeds(report('t1'));
    await assertFails(report('t2'));
  });
});
