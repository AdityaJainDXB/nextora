import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Switch,
  Text, TextInput, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, radius, shadow, space, touch, type as typeScale } from '../../theme';
import { fontFor, type Weight } from '../lib/fonts';
import { useLang } from '../lib/lang';
import { NIcon } from './icons/NIcon';
import type { IconName } from './icons/registry';
import Animated from 'react-native-reanimated';
import { Button as GSButton } from './gs/button';
import {
  CHECK_ENTER, SHEET_ENTER, motion, TOAST_ENTER, TOAST_EXIT, haptic, pressTransition, pressedScale, restScale, stateTransition,
} from '../lib/motion';

export { CHECK_ENTER, haptic };
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Tracks whether a finger is down, for press feedback (two state changes per tap, never per frame). */
export function usePressed() {
  const [pressed, setPressed] = React.useState(false);
  return { pressed, onPressIn: () => setPressed(true), onPressOut: () => setPressed(false) };
}
import { Badge as GSBadge } from './gs/badge';

type Variant = keyof typeof typeScale;

/** Text that always uses the right Noto font for the language on screen. */
export function T({
  children, v = 'body', w = 'regular', color = colors.text, style, lang, center, numberOfLines, ...rest
}: {
  children: React.ReactNode; v?: Variant; w?: Weight; color?: string; style?: StyleProp<TextStyle>;
  lang?: string; center?: boolean; numberOfLines?: number; accessibilityRole?: 'header' | 'text';
}) {
  const { shown, isRTL } = useLang();
  const code = lang ?? shown;
  return (
    <Text
      {...rest}
      numberOfLines={numberOfLines}
      style={[
        typeScale[v],
        { fontFamily: fontFor(code, w), color, textAlign: center ? 'center' : isRTL ? 'right' : 'left' },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export function Button({
  label, onPress, kind = 'primary', icon, art, disabled, a11y, small, style, textColor,
}: {
  label: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'light' | 'outlineLight';
  icon?: keyof typeof Ionicons.glyphMap; /** Picture icon for light buttons (secondary, ghost); wins over `icon`. */ art?: IconName; disabled?: boolean; a11y?: string; small?: boolean; style?: StyleProp<ViewStyle>;
  textColor?: string;
}) {
  // Built on gluestack-ui's Button; NEXTORA tokens live in gs/gluestack-ui-provider/config.ts.
  const variant = ({ primary: 'default', secondary: 'outline', ghost: 'ghost', danger: 'destructive', light: 'secondary', outlineLight: 'outline' } as const)[kind];
  const fg = textColor ?? {
    primary: colors.textOnDark, secondary: colors.primary, ghost: colors.primary, danger: colors.textOnDark, light: colors.night, outlineLight: colors.textOnDark,
  }[kind];
  const { isRTL } = useLang();
  const flip = isRTL && !!icon && /arrow-(forward|back)|chevron|send/.test(icon);
  const c = disabled ? colors.disabled : fg;
  const { pressed, onPressIn, onPressOut } = usePressed();
  return (
    <Animated.View style={[pressTransition, pressed && !disabled ? pressedScale : restScale, style]}>
    <GSButton
      variant={variant}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      pressRetentionOffset={16}
      isDisabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      accessibilityState={{ disabled: !!disabled }}
      className={`${small ? 'px-4 py-1.5' : 'px-5 py-3.5'} ${kind === 'outlineLight' ? 'bg-transparent border border-white/70' : ''} ${disabled ? 'opacity-100 bg-secondary border-0' : ''} ${textColor && kind === 'ghost' ? 'data-[hover=true]:bg-white/10 data-[active=true]:bg-white/10' : ''}`}
      style={{ minHeight: small ? 44 : 50 }}
    >
      {art && !disabled ? <NIcon name={art} size={small ? 18 : 20} /> : icon ? <Ionicons name={icon} size={small ? 15 : 17} color={c} style={flip ? { transform: [{ scaleX: -1 }] } : undefined} /> : null}
      <T v={small ? 'small' : 'body'} w="semibold" color={c} center style={{ flexShrink: 1 }}>{label}</T>
    </GSButton>
    </Animated.View>
  );
}

export function Chip({
  label, selected, onPress, disabled, icon,
}: { label: string; selected?: boolean; onPress?: () => void; disabled?: boolean; icon?: keyof typeof Ionicons.glyphMap }) {
  const { t } = useTranslation();
  const { pressed, onPressIn, onPressOut } = usePressed();
  return (
    <AnimatedPressable
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      pressRetentionOffset={16}
      disabled={disabled || !onPress}
      accessibilityRole={onPress ? 'checkbox' : 'text'}
      accessibilityState={{ checked: !!selected, disabled: !!disabled }}
      aria-checked={!!selected}
      aria-disabled={!!disabled || undefined}
      accessibilityLabel={`${label}, ${selected ? t('common.selected') : t('common.notSelected')}`}
      style={[styles.chip, stateTransition, selected && styles.chipOn, disabled && { opacity: 0.5 }, pressed ? pressedScale : restScale]}
    >
      {selected ? <Ionicons name="checkmark" size={16} color={colors.textOnDark} /> : icon ? <Ionicons name={icon} size={16} color={colors.textMuted} /> : null}
      <T v="small" w="semibold" color={selected ? colors.textOnDark : colors.text}>{label}</T>
    </AnimatedPressable>
  );
}

export function Tag({ label, tone = 'muted' }: { label: string; tone?: 'muted' | 'clay' | 'ink' | 'warning' | 'danger' }) {
  const map = {
    muted: [colors.surfaceAlt, colors.textMuted],
    clay: [colors.accentSoft, colors.accentText],
    ink: [colors.primarySoft, colors.primary],
    warning: [colors.warningSoft, colors.warning],
    danger: [colors.dangerSoft, colors.danger],
  }[tone];
  return (
    <GSBadge className="self-start rounded px-2 py-0.5" style={{ backgroundColor: map[0] }}>
      <T v="tiny" w="semibold" color={map[1]}>{label}</T>
    </GSBadge>
  );
}

export function Card({ children, style, onPress, a11y }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; a11y?: string }) {
  const { pressed, onPressIn, onPressOut } = usePressed();
  if (onPress) {
    return (
      <AnimatedPressable
        onPress={onPress}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        pressRetentionOffset={16}
        accessibilityRole="button"
        accessibilityLabel={a11y}
        style={[styles.card, stateTransition, style, pressed ? styles.cardPressed : restScale]}
      >
        {children}
      </AnimatedPressable>
    );
  }
  // Colour changes (a checklist step turning done) ease instead of snapping.
  return <Animated.View style={[styles.card, stateTransition, style]}>{children}</Animated.View>;
}

export function Row({ children, gap = space.sm, style, wrap }: { children: React.ReactNode; gap?: number; style?: StyleProp<ViewStyle>; wrap?: boolean }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, wrap && { flexWrap: 'wrap' }, style]}>{children}</View>;
}

export function Progress({ value, label }: { value: number; label: string }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }} style={styles.track}>
      {/* The fill is childless, so animating its width re-lays-out nothing else and keeps its rounded end. */}
      <Animated.View style={[styles.fill, motion.width, { width: `${pct}%` }]} />
    </View>
  );
}

const hueColor = { ink: colors.ink, clay: colors.accentText, night: colors.night };
export function Avatar({ initials, hue = 'ink', size = 48 }: { initials: string; hue?: keyof typeof hueColor; size?: number }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: hueColor[hue], alignItems: 'center', justifyContent: 'center' }}
    >
      <T w="bold" color={colors.textOnDark} lang="en" center v={size > 40 ? 'h2' : 'small'}>{initials}</T>
    </View>
  );
}

export function TextBadge({ text, size = 52 }: { text: string; size?: number }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: radius.md, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}
    >
      <T w="bold" lang="en" color={colors.primary} v={text.length > 2 ? 'tiny' : 'small'} center>{text}</T>
    </View>
  );
}

export function Empty({ icon = 'leaf-outline', text, action }: { icon?: keyof typeof Ionicons.glyphMap; text: string; action?: React.ReactNode }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}><Ionicons name={icon} size={28} color={colors.primary} /></View>
      <T center color={colors.textMuted}>{text}</T>
      {action}
    </View>
  );
}

export function Loading() {
  const { t } = useTranslation();
  return (
    <View style={[styles.empty, { flex: 1, justifyContent: 'center' }]} accessibilityLabel={t('common.loading')}>
      <ActivityIndicator color={colors.primary} size="large" />
      <T color={colors.textMuted}>{t('common.loading')}</T>
    </View>
  );
}

export function ErrorState({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return <Empty icon="alert-circle-outline" text={t('common.error')} action={<Button label={t('common.retry')} onPress={onRetry} kind="secondary" />} />;
}

export function ToggleRow({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <Row style={styles.toggleRow} gap={space.md}>
      {/* The whole text area toggles too, so the target is not just the 40×20 switch. */}
      <Pressable style={{ flex: 1 }} onPress={() => onChange(!value)} accessible={false}>
        <T v="small" w="semibold">{label}</T>
        {hint ? <T v="tiny" color={colors.textMuted}>{hint}</T> : null}
      </Pressable>
      <Switch
        value={value}
        onValueChange={onChange}
        accessibilityLabel={label}
        trackColor={{ true: colors.accent, false: colors.border }}
        thumbColor={colors.surface}
      />
    </Row>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  const { shown, isRTL } = useLang();
  return (
    <View style={{ gap: space.xs }}>
      <T v="small" w="semibold">{label}</T>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.textMuted}
        {...props}
        style={[styles.input, { fontFamily: fontFor(shown), textAlign: isRTL ? 'right' : 'left' }, props.style]}
      />
      {hint ? <T v="tiny" color={colors.textMuted}>{hint}</T> : null}
    </View>
  );
}

export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {/* The scrim fades in place; only the sheet travels up. */}
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel={t('common.close')} accessibilityRole="button" />
      <Animated.View entering={SHEET_ENTER} style={styles.sheetWrap} pointerEvents="box-none">
        <View style={styles.sheet}>
        <View style={styles.grabber} accessible={false} />
        <Row style={{ justifyContent: 'space-between', marginBottom: space.md }}>
          <T v="h2" w="bold" style={{ flex: 1 }} accessibilityRole="header">{title}</T>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} style={styles.iconBtn}>
            <Ionicons name="close" size={22} color={colors.text} />
          </Pressable>
        </Row>
        <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </View>
      </Animated.View>
    </Modal>
  );
}

export function IconButton({ icon, label, onPress, color = colors.text }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; color?: string }) {
  return (
    <IconPress onPress={onPress} label={label}><Ionicons name={icon} size={22} color={color} /></IconPress>
  );
}

export function Toast({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <Animated.View key={text} entering={TOAST_ENTER} exiting={TOAST_EXIT} style={styles.toast} accessibilityLiveRegion="polite" pointerEvents="none">
      <Ionicons name="checkmark-circle" size={18} color={colors.accent} />
      <T v="small" color={colors.textOnDark} style={{ flexShrink: 1 }}>{text}</T>
    </Animated.View>
  );
}

export function useToast(): [string | null, (s: string) => void] {
  const [msg, setMsg] = React.useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = (s: string) => {
    setMsg(s);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), 2400);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return [msg, show];
}

export const styles = StyleSheet.create({
  pad: { padding: space.md, gap: space.md },
  frame: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center' },
  footer: { padding: space.md, borderTopWidth: 1, borderTopColor: colors.border, width: '100%', maxWidth: 640, alignSelf: 'center' },
  btn: {
    minHeight: touch, paddingHorizontal: space.md, paddingVertical: 10, borderRadius: radius.md,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, borderWidth: 1.5,
  },
  btnSmall: { paddingHorizontal: 12, paddingVertical: 6 },
  chip: {
    minHeight: 40, paddingHorizontal: 16, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
    backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', gap: 6,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  tag: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, alignSelf: 'flex-start' },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.md, gap: space.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, ...shadow },
  cardPressed: { transform: [{ scale: 0.985 }] },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceAlt, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4, backgroundColor: colors.accent },
  empty: { alignItems: 'center', gap: space.md, padding: space.xl },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  toggleRow: { minHeight: touch, paddingVertical: space.xs },
  input: {
    minHeight: touch, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    paddingHorizontal: 12, paddingVertical: 10, backgroundColor: colors.surface, color: colors.text, fontSize: 16,
  },
  scrim: { flex: 1, backgroundColor: colors.scrim },
  // iOS 27 sheet: floats 6pt in from the edges, 38pt top corners, soft 48pt shadow, grabber on top.
  sheet: {
    backgroundColor: colors.bg, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet,
    borderBottomLeftRadius: 32, borderBottomRightRadius: 32,
    paddingHorizontal: space.lg, paddingBottom: space.lg, paddingTop: space.md, maxHeight: '100%',
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 12,
  },
  sheetWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '85%', width: '100%', maxWidth: 652, alignSelf: 'center', padding: 6 },
  grabber: { alignSelf: 'center', width: 60, height: 4, borderRadius: 100, backgroundColor: colors.grabber, marginBottom: space.sm },
  iconBtn: { width: touch, height: touch, alignItems: 'center', justifyContent: 'center', borderRadius: touch / 2 },
  toast: {
    position: 'absolute', bottom: space.lg, left: space.md, right: space.md, backgroundColor: colors.night,
    borderRadius: radius.md, padding: space.md, flexDirection: 'row', gap: space.sm, alignItems: 'center',
  },
});

/** Calendar-style date block for events: month above a large day number. */
export function DateBadge({ date, lang }: { date: Date; lang: string }) {
  return (
    <View accessible={false} style={{ width: 56, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center' }}>
      <View style={{ alignSelf: 'stretch', backgroundColor: colors.primary, paddingVertical: 2 }}>
        <T v="tiny" w="bold" color={colors.textOnDark} center>{date.toLocaleDateString(lang, { month: 'short' }).toUpperCase()}</T>
      </View>
      <T v="h2" w="bold" center>{date.getDate()}</T>
      <T v="tiny" color={colors.textMuted} center>{date.toLocaleDateString(lang, { weekday: 'short' })}</T>
    </View>
  );
}

function IconPress({ onPress, label, children }: { onPress: () => void; label: string; children: React.ReactNode }) {
  const { pressed, onPressIn, onPressOut } = usePressed();
  return (
    <AnimatedPressable
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={[styles.iconBtn, pressTransition, pressed ? { transform: [{ scale: 0.9 }] } : restScale]}
    >
      {children}
    </AnimatedPressable>
  );
}
