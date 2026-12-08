import type { Ionicons } from '@expo/vector-icons';
import type { Href } from 'expo-router';
import type { IconName } from '../components/icons/registry';
import type { Persona, Role } from '../store/types';

export const personaIcon: Record<Persona, keyof typeof Ionicons.glyphMap> = {
  justArrived: 'airplane-outline',
  family: 'people-outline',
  moving: 'swap-horizontal-outline',
  belong: 'home-outline',
};

/** Who the app is set up for: a newcomer persona, or a volunteer guide. */
export type Audience = Persona | 'volunteer';
export const audienceOf = (role: Role, persona: Persona): Audience => (role === 'volunteer' ? 'volunteer' : persona);

type ShortcutKey = 'matches' | 'guides' | 'forum' | 'events' | 'schools' | 'property' | 'timeline' | 'services' | 'explore' | 'ask';

/** Home shortcut buttons. `label` is an i18n key. */
export const shortcuts: Record<ShortcutKey, { href: Href; label: string; icon: keyof typeof Ionicons.glyphMap; art: IconName }> = {
  matches: { href: '/matches', label: 'home.matchesCta', icon: 'people-outline', art: 'users' },
  guides: { href: '/guides', label: 'home.guides', icon: 'map-outline', art: 'book-open' },
  forum: { href: '/forum', label: 'home.forum', icon: 'chatbox-ellipses-outline', art: 'messages-square' },
  events: { href: '/events', label: 'events.meetups', icon: 'calendar-outline', art: 'calendar' },
  schools: { href: '/guides/schools', label: 'guides.card_schools', icon: 'school-outline', art: 'school' },
  property: { href: '/guides/property', label: 'guides.card_property', icon: 'home-outline', art: 'home' },
  timeline: { href: '/guides/timeline', label: 'guides.card_timeline', icon: 'calendar-outline', art: 'list-checks' },
  services: { href: '/guides/services', label: 'guides.card_services', icon: 'construct-outline', art: 'plug' },
  explore: { href: '/guides/explore', label: 'guides.card_explore', icon: 'compass-outline', art: 'map' },
  ask: { href: '/ask', label: 'home.askCta', icon: 'chatbubble-ellipses-outline', art: 'circle-help' },
};

/** Which Home shortcuts each persona sees, most useful first. Guides is always there. */
export const personaShortcuts: Record<Audience, ShortcutKey[]> = {
  justArrived: ['timeline', 'ask', 'matches', 'guides'],
  family: ['schools', 'services', 'matches', 'guides'],
  moving: ['property', 'services', 'explore', 'guides'],
  belong: ['events', 'forum', 'matches', 'guides'],
  volunteer: ['matches', 'forum', 'events', 'guides'],
};

/** Guide cards shown first (and marked "For you") on the Guides hub. */
export const personaGuides: Record<Audience, string[]> = {
  justArrived: ['timeline', 'services'],
  family: ['schools', 'services'],
  moving: ['property', 'explore'],
  belong: ['events', 'explore'],
  volunteer: ['events'],
};

/** Ask tab: three suggested questions per persona (i18n keys ask.q_<audience>_<n>). */
export const askSuggestions = (a: Audience): string[] => [1, 2, 3].map((n) => `ask.q_${a}_${n}`);
