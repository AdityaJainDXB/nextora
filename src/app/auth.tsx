import React, { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { colors, radius, space } from '../../theme';
import { AgeGate } from '../components/AgeGate';
import { Button, Empty, Field, IconButton, Row, T, Tag } from '../components/ui';
import { Screen, Segmented } from '../components/layout';
import {
  WEB_AUTH_URL, completeSocialRedirect, emailLinkAvailable, errorKey, sendEmailLink, sendReset, signInWithApple,
  signInWithEmail, signInWithGoogle, signUpWithEmail, socialSignInAvailable,
} from '../lib/account';
import { useAuth } from '../lib/auth';
import { backendMode } from '../lib/firebase';
import { useLang } from '../lib/lang';
import { useStore } from '../store/AppStore';

type Mode = 'signup' | 'signin';

export default function AuthScreen() {
  const params = useLocalSearchParams<{ mode?: Mode }>();
  const { t } = useTranslation();
  const { isRTL, lang } = useLang();
  const { refresh } = useAuth();
  const [mode, setMode] = useState<Mode>(params.mode === 'signin' ? 'signin' : 'signup');
  // Sign-up asks for age before anything else; nothing is created before it passes.
  const [agePassed, setAgePassed] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [webOnly, setWebOnly] = useState(false);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/welcome'));

  const run = async (fn: () => Promise<unknown>, okText?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (okText) setMsg({ tone: 'ok', text: okText });
    } catch (e) {
      const key = errorKey(e);
      const code = (e as { code?: unknown })?.code;
      // Firebase errors are intentionally translated instead of showing raw server
      // messages, which may contain user data. Include only a sanitized code when
      // a new/unmapped backend error needs diagnosis.
      const safeCode = key === 'generic' && typeof code === 'string' && /^[a-z0-9/-]+$/i.test(code)
        ? ` [${code}]`
        : '';
      setMsg({ tone: 'err', text: `${t(`authErr.${key}`)}${safeCode}` });
    } finally {
      setBusy(false);
    }
  };

  // Web: finish a Google/Apple sign-in that fell back to a full-page redirect.
  useEffect(() => {
    if (backendMode === 'off' || !socialSignInAvailable()) return;
    completeSocialRedirect()
      .then(async (u) => { if (u) { await refresh(); router.replace('/'); } })
      .catch((e) => setMsg({ tone: 'err', text: t(`authErr.${errorKey(e)}`) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const social = (p: 'apple' | 'google') => {
    if (!socialSignInAvailable()) { setMsg(null); setWebOnly(true); return; }
    run(async () => {
      const u = await (p === 'apple' ? signInWithApple : signInWithGoogle)(mode === 'signup' && agePassed, lang);
      if (!u) return; // redirecting
      // Same as email: existing users go home; new ones are routed to /age and onboarding.
      await refresh();
      router.replace('/');
    });
  };

  const BackBtn = <IconButton icon={isRTL ? 'arrow-forward' : 'arrow-back'} label={t('common.back')} onPress={back} />;

  if (backendMode === 'off') {
    return (
      <Screen>
        {BackBtn}
        <Empty icon="cloud-offline-outline" text={t('auth.notSetUp')} />
      </Screen>
    );
  }

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const pwOk = password.length >= 8;

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}>
        {BackBtn}
        {backendMode === 'local' ? <Tag label={t('auth.localBackend')} tone="warning" /> : null}
      </Row>

      <Segmented
        label={t('auth.title')}
        options={[{ key: 'signup', label: t('auth.signUp') }, { key: 'signin', label: t('auth.signIn') }]}
        value={mode}
        onChange={(m) => { setMode(m); setMsg(null); }}
      />

      {mode === 'signup' && !agePassed ? (
        <AgeGate onPass={() => setAgePassed(true)} onUnderAge={() => router.replace('/under-18')} />
      ) : (
        <View style={{ gap: space.md }}>
          <T v="h1" w="bold" accessibilityRole="header">{mode === 'signup' ? t('auth.createTitle') : t('auth.welcomeBack')}</T>

          {/* Apple and Google: Firebase popup (redirect fallback) on web. Expo Go has no native
              modules for them, so on iOS/Android we offer to open the web app instead. */}
          {(['apple', 'google'] as const).map((p) => (
            <Button key={p} label={t(`auth.${p}`)} icon={p === 'apple' ? 'logo-apple' : 'logo-google'} kind="secondary"
              disabled={busy} onPress={() => social(p)} />
          ))}
          {webOnly ? (
            <View style={[styles.msg, { backgroundColor: colors.accentSoft, gap: space.sm }]}>
              <T v="small" color={colors.accentText}>{t('auth.socialWebOnly')}</T>
              <Button small kind="secondary" icon="open-outline" label={t('auth.openWebApp')} onPress={() => Linking.openURL(WEB_AUTH_URL)} />
            </View>
          ) : null}

          <Row gap={space.sm}>
            <View style={styles.rule} />
            <T v="small" color={colors.textMuted}>{t('auth.or')}</T>
            <View style={styles.rule} />
          </Row>

          <Field label={t('auth.email')} value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" inputMode="email" />
          <Field
            label={t('auth.password')}
            hint={mode === 'signup' ? t('auth.passwordHint') : undefined}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          />
          <Button
            label={mode === 'signup' ? t('auth.create') : t('auth.signIn')}
            disabled={!emailOk || !pwOk || busy}
            onPress={() =>
              run(async () => {
                if (mode === 'signup') await signUpWithEmail(email, password, lang);
                else await signInWithEmail(email, password);
                await refresh();
                router.replace('/');
              })
            }
          />

          <Button
            small
            kind="ghost"
            icon="mail-outline"
            label={t('auth.emailLink')}
            disabled={!emailOk || busy}
            onPress={() =>
              emailLinkAvailable()
                ? run(() => sendEmailLink(email), t('auth.linkSent'))
                : setMsg({ tone: 'err', text: t('auth.linkNotConfigured') })
            }
          />
          {mode === 'signin' ? (
            <Button small kind="ghost" icon="key-outline" label={t('auth.forgot')} disabled={!emailOk || busy} onPress={() => run(() => sendReset(email), t('auth.resetSent'))} />
          ) : null}
        </View>
      )}

      {msg ? (
        <Row gap={space.xs} style={[styles.msg, { backgroundColor: msg.tone === 'ok' ? colors.accentSoft : colors.dangerSoft }]}>
          <Ionicons name={msg.tone === 'ok' ? 'checkmark-circle-outline' : 'alert-circle-outline'} size={18} color={msg.tone === 'ok' ? colors.accentText : colors.danger} />
          <T v="small" color={msg.tone === 'ok' ? colors.accentText : colors.danger} style={{ flex: 1 }} accessibilityRole="text">{msg.text}</T>
        </Row>
      ) : null}

    </Screen>
  );
}

const styles = StyleSheet.create({
  rule: { flex: 1, height: 1, backgroundColor: colors.border },
  msg: { padding: space.md, borderRadius: radius.md, alignItems: 'flex-start' },
});
