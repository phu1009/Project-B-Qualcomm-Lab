// Brand tokens from the Figma design (Inventory Management System Mobile App):
// white pages, black bars and cards, red accents, orange name, green "ready" tags.
export const Brand = {
  red: '#D02933',
  redDark: '#A81E27',
  redSoft: '#FDECEE',
  black: '#050507',
  card: '#0E0E12',
  cardLine: '#26262D',
  white: '#FFFFFF',
  page: '#FFFFFF',
  ink: '#111114',
  muted: '#6B6B75',
  line: '#E3E3E8',
  field: '#F4F4F6',
  orange: '#F0812E',
  orangeSoft: '#FDF1E7',
  green: '#2F9E6E',
  greenDark: '#1F6B4A',
  greenSoft: '#E7F6EF',
  amber: '#B7791F',
  amberSoft: '#FDF6E7',
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 18,
  xl: 24,
  pill: 999,
} as const;

// Human-friendly item name: model class names use dashes (Arduino-UNO-R3).
export function displayItemName(name: string | null | undefined): string {
  if (!name) return 'Unknown item';
  return name.replace(/-/g, ' ');
}

export function initialsOf(value: string | null | undefined): string {
  if (!value) return '?';
  const parts = value.replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/);
  const letters = parts.length > 1
    ? parts[0][0] + parts[1][0]
    : value.replace(/[^A-Za-z0-9]/g, '').slice(0, 2);
  return letters.toUpperCase();
}
