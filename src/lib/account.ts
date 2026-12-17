// Accounts: sign-up/in, the age gate, email verification and links, sign-out
// everywhere, export, deletion, and syncing profile and consents to Firestore.
import { Platform, Share } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  EmailAuthProvider, GoogleAuthProvider, OAuthProvider, createUserWithEmailAndPassword, getRedirectResult,
  signInWithPopup, signInWithRedirect, type AuthProvider, deleteUser, isSignInWithEmailLink, reauthenticateWithCredential, reauthenticateWithPopup,
  reload, sendEmailVerification, sendPasswordResetEmail, sendSignInLinkToEmail, signInWithEmailAndPassword,
  signInWithEmailLink, signOut, type User,
} from 'firebase/auth';
import {
  addDoc, collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, updateDoc, where, writeBatch, increment, startAfter, type DocumentReference, type Firestore, type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { fb } from './firebase';
import { buildPublicProfile, directoryEntry } from '../shared/publicProfile';
import type { ConsentKey, Profile } from '../store/types';

const EMAIL_KEY = 'nextora:emailForLink';
export const MIN_AGE = 18;

/** The age gate. Only the yes/no outcome is used; the age itself is never stored. */
export const isAdult = (age: number) => Number.isInteger(age) && age >= MIN_AGE && age < 130;

const need = () => {
  const s = fb();
  if (!s) throw Object.assign(new Error('Backend not set up'), { code: 'nextora/not-configured' });
  return s;
};

/** Friendly error key for the UI; never shows raw Firebase errors. */
export function errorKey(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  const map: Record<string, string> = {
    'auth/email-already-in-use': 'emailInUse',
    'auth/email-already-exists': 'emailInUse',
    'auth/invalid-email': 'invalidEmail',
    'auth/weak-password': 'weakPassword',
    'auth/password-does-not-meet-requirements': 'weakPassword',
    'auth/invalid-credential': 'wrongCredentials',
    'auth/wrong-password': 'wrongCredentials',
    'auth/user-not-found': 'wrongCredentials',
    'auth/too-many-requests': 'tooMany',
    'auth/network-request-failed': 'network',
    'auth/invalid-action-code': 'linkExpired',
    'auth/expired-action-code': 'linkExpired',
    'nextora/not-configured': 'notConfigured',
    'nextora/not-verified': 'notVerifiedYet',
    'auth/requires-recent-login': 'signInAgain',
    'auth/missing-password': 'wrongCredentials',
    'auth/operation-not-allowed': 'providerOff',
    'auth/unauthorized-domain': 'unauthorizedDomain',
    'auth/popup-closed-by-user': 'popupClosed',
    'auth/cancelled-popup-request': 'popupClosed',
    'auth/user-cancelled': 'popupClosed',
    'auth/account-exists-with-different-credential': 'differentCredential',
    'permission-denied': 'notAllowed',
  };
  return map[code] ?? 'generic';
}

/** Creates users/{uid}. Call only right after the person passed the age gate. */
export async function createAccountDoc(uid: string, language: string) {
  const { db } = need();
  await setDoc(doc(db, 'users', uid), { ageConfirmedAt: serverTimestamp(), createdAt: serverTimestamp(), language });
}

export async function hasAccountDoc(uid: string) {
  const { db } = need();
  return (await getDoc(doc(db, 'users', uid))).exists();
}

export async function signUpWithEmail(email: string, password: string, language: string) {
  const { auth } = need();
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await createAccountDoc(cred.user.uid, language);
  await AsyncStorage.removeItem(LINK_KEY);
  await sendEmailVerification(cred.user);
  return cred.user;
}

export async function signInWithEmail(email: string, password: string) {
  const { auth } = need();
  const { user } = await signInWithEmailAndPassword(auth, email.trim(), password);
  await AsyncStorage.removeItem(LINK_KEY);
  return user;
}

export async function sendReset(email: string) {
  const { auth } = need();
  await sendPasswordResetEmail(auth, email.trim());
}

export async function resendVerification(user: User) {
  await sendEmailVerification(user);
}

/** Reloads the user and forces a fresh token so rules see email_verified. */
export async function refreshVerification(user: User) {
  await reload(user);
  await user.getIdToken(true);
  return user.emailVerified;
}

// ---- Google and Apple (web only; Expo Go has no native modules for them) ----

/** Web app address used by native builds to send people to Google/Apple sign-in. */
export const WEB_AUTH_URL = 'https://nextora-psi.vercel.app/auth';

export const socialSignInAvailable = () => Platform.OS === 'web';

/**
 * Popup first; if the browser blocks it, fall back to a full-page redirect
 * (the result is then picked up by completeSocialRedirect on return).
 * If the person already passed the age gate on this screen, a brand-new account
 * gets its users/{uid} doc now; otherwise the app routes them to /age.
 * Returns the user, or null when the page is redirecting.
 */
async function socialSignIn(provider: AuthProvider, agePassed: boolean, language: string) {
  const { auth } = need();
  if (Platform.OS !== 'web') throw Object.assign(new Error('web only'), { code: 'nextora/web-only' });
  try {
    const cred = await signInWithPopup(auth, provider);
    if (agePassed && !(await hasAccountDoc(cred.user.uid))) await createAccountDoc(cred.user.uid, language);
    return cred.user;
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw e;
  }
}

export function signInWithGoogle(agePassed = false, language = 'en') {
  const p = new GoogleAuthProvider();
  p.setCustomParameters({ prompt: 'select_account' });
  return socialSignIn(p, agePassed, language);
}

export function signInWithApple(agePassed = false, language = 'en') {
  const p = new OAuthProvider('apple.com');
  p.addScope('email');
  p.addScope('name');
  return socialSignIn(p, agePassed, language);
}

/** After a redirect sign-in comes back. New accounts are sent through /age by the app. */
export async function completeSocialRedirect() {
  const s = fb();
  if (!s || Platform.OS !== 'web') return null;
  return (await getRedirectResult(s.auth))?.user ?? null;
}

// ---- Email link ----

/** Where the sign-in link returns to. On native this needs a configured link domain. */
function linkUrl(): string | null {
  if (Platform.OS === 'web') {
    // GitHub Pages serves the app under a base path (e.g. /nextora); the link must come back inside it.
    const base: unknown = Constants.expoConfig?.experiments?.baseUrl;
    const prefix = typeof base === 'string' ? base.replace(/\/+$/, '') : '';
    return `${window.location.origin}${prefix}/auth-link`;
  }
  const domain: unknown = Constants.expoConfig?.extra?.emailLinkDomain;
  // Expo turns a null config value into {}, so check for a real string.
  return typeof domain === 'string' && domain ? `https://${domain}/auth-link` : null;
}

export const emailLinkAvailable = () => linkUrl() !== null;

export async function sendEmailLink(email: string) {
  const { auth } = need();
  const url = linkUrl();
  if (!url) throw Object.assign(new Error('link domain'), { code: 'nextora/not-configured' });
  await sendSignInLinkToEmail(auth, email.trim(), { url, handleCodeInApp: true });
  await AsyncStorage.setItem(EMAIL_KEY, email.trim());
}

export async function completeEmailLink(href: string, typedEmail?: string) {
  const { auth } = need();
  if (!isSignInWithEmailLink(auth, href)) throw Object.assign(new Error('bad link'), { code: 'auth/invalid-action-code' });
  const email = typedEmail?.trim() || (await AsyncStorage.getItem(EMAIL_KEY));
  if (!email) return null; // ask the person to type the email they used
  const cred = await signInWithEmailLink(auth, email, href);
  await AsyncStorage.removeItem(EMAIL_KEY);
  await AsyncStorage.setItem(LINK_KEY, cred.user.uid);
  return cred.user;
}

/**
 * A new account from an email link failed the age gate: remove the auth user
 * straight away so nothing about them is kept.
 */
export async function discardUnderAgeAccount(user: User) {
  const { auth } = need();
  try { await deleteUser(user); } finally { await signOut(auth).catch(() => {}); }
}

// ---- Session ----

export async function signOutHere() {
  const s = fb();
  if (s) await signOut(s.auth);
}

// ---- Data rights ----

/** Everything stored about me, read with my own permissions, as JSON. */
export async function exportMyData(): Promise<void> {
  const { db, auth } = need();
  const u = auth.currentUser!;
  const one = async (path: string) => { const d = await getDoc(doc(db, path)).catch(() => null); return d?.exists() ? d.data() : null; };
  const many = async (path: string) => (await getDocs(collection(db, path)).catch(() => null))?.docs.map((d) => ({ id: d.id, ...d.data() })) ?? [];
  const conns = (await getDocs(query(collection(db, 'connections'), where('members', 'array-contains', u.uid))).catch(() => null))?.docs ?? [];
  const data = {
    exportedAt: new Date().toISOString(),
    account: { uid: u.uid, email: u.email, emailVerified: u.emailVerified, createdAt: u.metadata.creationTime },
    user: await one(`users/${u.uid}`),
    privateProfile: await one(`users/${u.uid}/private/profile`),
    publicProfile: await one(`publicProfiles/${u.uid}`),
    progress: await many(`users/${u.uid}/progress`),
    consentLog: await many(`users/${u.uid}/consentLog`),
    matchDecisions: await many(`matchDecisions/${u.uid}/items`),
    blocks: await many(`blocks/${u.uid}/blocked`),
    connections: await Promise.all(conns.map(async (c) => ({
      id: c.id, ...c.data(),
      myMessages: (await many(`chats/${c.id}/messages`)).filter((m) => (m as { from?: string }).from === u.uid),
    }))),
  };
  const json = JSON.stringify(data, null, 2);
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nextora-my-data.json';
    a.click();
    URL.revokeObjectURL(url);
  } else {
    await Share.share({ title: 'nextora-my-data.json', message: json });
  }
}

// Firebase reports email-link accounts as password ones, so remember who signed in by link.
const LINK_KEY = 'nextora.emailLinkUid';
export const signedInByLink = async (uid: string) => (await AsyncStorage.getItem(LINK_KEY)) === uid;

/**
 * Proves it's still the same person before anything is removed. A typed password is always checked.
 * Without one, a sign-in from the last five minutes counts; email-link accounts have no other way.
 */
async function confirmIdentity(u: User, password: string) {
  if (password) {
    await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email ?? '', password));
    return;
  }
  const { authTime } = await u.getIdTokenResult();
  if (Date.now() - Date.parse(authTime) < 5 * 60_000) return;
  const provider = u.providerData[0]?.providerId;
  if (provider === 'google.com') await reauthenticateWithPopup(u, new GoogleAuthProvider());
  else if (provider === 'apple.com') await reauthenticateWithPopup(u, new OAuthProvider('apple.com'));
  else throw Object.assign(new Error('sign in again'), { code: 'auth/requires-recent-login' });
}

/**
 * Deletes the account from the device (no server code on the free plan): my documents, posts,
 * replies and conversations, then the sign-in itself. Reports, upvotes and the conversations the
 * rules keep as evidence stay.
 */
/** Every meetup anyone can see; the rules allow 100 a page. */
async function visibleMeetups(db: Firestore) {
  const visible = [collection(db, 'events'), where('hidden', '==', false)] as const;
  const found: QueryDocumentSnapshot[] = [];
  let page = query(...visible, limit(100));
  for (;;) {
    const snap = await getDocs(page);
    found.push(...snap.docs);
    if (snap.size < 100) return found;
    page = query(...visible, startAfter(snap.docs[99]), limit(100));
  }
}

/** Votes carry my uid so they can be listed; ones cast before that are found post by post. */
async function removeMyVotes(db: Firestore, uid: string) {
  const tagged = await getDocs(query(collectionGroup(db, 'votes'), where('uid', '==', uid)));
  const posts = await getDocs(query(collection(db, 'forumPosts'), where('hidden', '==', false)));
  const older = await Promise.all(posts.docs.map((p) => getDoc(doc(p.ref, 'votes', uid))));
  const mine = new Map([...tagged.docs, ...older.filter((v) => v.exists())].map((v) => [v.ref.path, v.ref]));
  for (const vote of mine.values()) {
    const b = writeBatch(db);
    b.delete(vote);
    b.update(vote.parent.parent!, { upvotes: increment(-1) });
    await b.commit();
  }
}

export async function deleteMyAccount(password: string) {
  const { db, auth } = need();
  const u = auth.currentUser!;
  await confirmIdentity(u, password);
  const uid = u.uid;
  const wipe = async (path: string, del: (ref: DocumentReference) => Promise<void> = deleteDoc) => {
    const snap = await getDocs(collection(db, path)).catch(() => null);
    await Promise.all((snap?.docs ?? []).map((d) => del(d.ref)));
  };
  // The rules keep conversations with people who still have an account.
  const remove = (ref: DocumentReference) => deleteDoc(ref).catch((e) => {
    if (e.code !== 'permission-denied') throw e;
  });
  // Posts and replies stay as empty "deleted" markers so other people's answers still make sense.
  const posts = await getDocs(query(collection(db, 'forumPosts'), where('authorUid', '==', uid)));
  await Promise.all(posts.docs.map((p) => updateDoc(p.ref, { deleted: true, title: '', body: '', displayName: '', updatedAt: serverTimestamp() })));
  const replies = await getDocs(query(collectionGroup(db, 'replies'), where('authorUid', '==', uid)));
  await Promise.all(replies.docs.map((r) => updateDoc(r.ref, { deleted: true, body: '', displayName: '' })));
  await removeMyVotes(db, uid);
  // My RSVPs. Tagged ones include hidden meetups; older ones are found by going through the lists.
  // An unverified account may not list meetups, and couldn't have joined one.
  const meetups = await visibleMeetups(db).catch((e) => {
    if (e.code !== 'permission-denied') throw e;
    return [];
  });
  const tagged = await getDocs(query(collectionGroup(db, 'rsvps'), where('uid', '==', uid)));
  const guideEvents = await getDocs(collection(db, 'content', 'events', 'items'));
  await Promise.all([
    ...tagged.docs.map((r) => deleteDoc(r.ref)),
    ...[...meetups, ...guideEvents.docs].map((e) => deleteDoc(doc(e.ref, 'rsvps', uid))),
  ]);
  // What I sent stays with the person I sent it to; a conversation is cleared once both have left.
  const conns = await getDocs(query(collection(db, 'connections'), where('members', 'array-contains', uid)));
  for (const c of conns.docs) {
    const { members, to, status } = c.data() as { members: string[]; to: string; status: string };
    const contact = (member: string) => doc(db, 'connections', c.id, 'contact', member);
    await deleteDoc(contact(uid));
    // Removing their contact doc is only allowed once they have left, so it doubles as the check.
    const theyLeft = await deleteDoc(contact(members.find((m) => m !== uid)!)).then(() => true, (e) => {
      if (e.code !== 'permission-denied') throw e;
      return false;
    });
    if (theyLeft) await wipe(`chats/${c.id}/messages`, remove);
    if (theyLeft || (to === uid && (status === 'pending' || status === 'declined'))) await remove(c.ref);
  }
  // Meetups I host (their RSVP docs first).
  const hosted = await getDocs(query(collection(db, 'events'), where('hostUid', '==', uid), limit(100))).catch(() => null);
  for (const e of hosted?.docs ?? []) {
    await wipe(`events/${e.id}/rsvps`);
    await deleteDoc(e.ref);
  }
  await wipe(`users/${uid}/progress`);
  await wipe(`users/${uid}/consentLog`);
  await wipe(`users/${uid}/notifications`);
  await wipe(`users/${uid}/saves`);
  await wipe(`matchDecisions/${uid}/items`);
  await wipe(`blocks/${uid}/blocked`);
  // The rate-limit record can't be deleted, so empty the ids it holds (they name who I wrote to).
  const stamps = await getDoc(doc(db, 'limits', uid));
  if (stamps.exists()) {
    const ids = Object.keys(stamps.data()).filter((k) => k.endsWith('Id'));
    if (ids.length) await updateDoc(stamps.ref, Object.fromEntries(ids.map((k) => [k, ''])));
  }
  for (const path of [`users/${uid}/private/profile`, `directory/${uid}`, `publicProfiles/${uid}`, `users/${uid}`]) {
    await deleteDoc(doc(db, path)).catch(() => {});
  }
  await deleteUser(u);
}

// ---- Profile and consents ----

/** Private profile and its public mirror in one batch; the rules check they match. */
export async function saveProfile(uid: string, p: Profile) {
  const { db } = need();
  const role = await getDoc(doc(db, 'roles', uid)).then((d) => (d.exists() ? d.data().role : null)).catch(() => null);
  const data: Record<string, unknown> = {
    displayName: p.displayName.trim(), role: p.role, persona: p.persona, emirate: p.emirate,
    neighbourhood: p.neighbourhood.trim(), interests: p.interests, family: p.family, languages: p.languages,
    visibility: p.visibility, updatedAt: serverTimestamp(),
  };
  if (p.reason) data.reason = p.reason;
  const pub = buildPublicProfile({ ...p, displayName: p.displayName.trim(), neighbourhood: p.neighbourhood.trim(), reason: p.reason ?? undefined }, role === 'team');
  const b = writeBatch(db);
  b.set(doc(db, 'users', uid, 'private', 'profile'), data);
  b.set(doc(db, 'publicProfiles', uid), { ...pub, updatedAt: serverTimestamp() });
  b.set(doc(db, 'directory', uid), directoryEntry(pub));
  await b.commit();
}

export async function loadProfile(uid: string): Promise<Profile | null> {
  const { db } = need();
  const snap = await getDoc(doc(db, 'users', uid, 'private', 'profile'));
  if (!snap.exists()) return null;
  // Profiles saved before the directory existed are added the next time their owner signs in.
  if (!(await getDoc(doc(db, 'directory', uid))).exists()) {
    const pub = await getDoc(doc(db, 'publicProfiles', uid));
    if (pub.exists()) await setDoc(doc(db, 'directory', uid), directoryEntry(pub.data()));
  }
  const { updatedAt: _u, ...rest } = snap.data();
  return { reason: null, ...rest } as Profile;
}

export async function logConsent(uid: string, key: ConsentKey, granted: boolean, version: string) {
  const { db } = need();
  await addDoc(collection(db, 'users', uid, 'consentLog'), { key, granted, version, at: serverTimestamp() });
  await updateDoc(doc(db, 'users', uid), { [`consents.${key}`]: { granted, version } });
}

export async function saveLanguage(uid: string, language: string) {
  const { db } = need();
  await updateDoc(doc(db, 'users', uid), { language });
}

export async function reportTranslation(uid: string, screen: string, note: string, lang: string) {
  const { db } = need();
  const ref = doc(collection(db, 'translationReports'));
  const b = writeBatch(db);
  b.set(doc(db, 'limits', uid), { lastTranslationAt: serverTimestamp(), lastTranslationId: ref.id }, { merge: true });
  b.set(ref, { uid, screen: screen.slice(0, 120), note: note.slice(0, 1000), lang, at: serverTimestamp() });
  await b.commit();
}

export async function saveSettings(uid: string, patch: Partial<{ matchingOn: boolean; assistantOn: boolean; showSample: boolean }>) {
  const { db } = need();
  await updateDoc(doc(db, 'users', uid), patch);
}

/** roles/{uid}, set by a person in the Firebase console. */
async function roleDoc(uid: string) {
  const s = fb();
  if (!s) return null;
  const d = await getDoc(doc(s.db, 'roles', uid)).catch(() => null);
  return d?.data() ?? null;
}

/** Moderator / team role. */
export const myRole = async (uid: string): Promise<string | null> => (await roleDoc(uid))?.role ?? null;

export async function canHost(uid: string) {
  const r = await roleDoc(uid);
  return r?.host === true || ['moderator', 'admin'].includes(r?.role);
}

/**
 * Local test backend only: the Auth emulator never sends real email, it records
 * the link. This opens that recorded link, which verifies the address exactly as
 * clicking the email would. Never used against a real Firebase project.
 */
export async function verifyViaEmulator(user: User): Promise<boolean> {
  const { usingEmulators, emulatorHost } = await import('./firebase');
  if (!usingEmulators) return false;
  const base = `http://${emulatorHost()}:9099`;
  const res = await fetch(`${base}/emulator/v1/projects/demo-nextora/oobCodes`);
  const { oobCodes } = (await res.json()) as { oobCodes: { email: string; requestType: string; oobLink: string }[] };
  const link = oobCodes.filter((c) => c.email === user.email && c.requestType === 'VERIFY_EMAIL').pop()?.oobLink;
  if (!link) return false;
  await fetch(link.replace('127.0.0.1', emulatorHost()).replace('localhost', emulatorHost()));
  return refreshVerification(user);
}
