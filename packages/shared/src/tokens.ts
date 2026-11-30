/**
 * ARETE DESIGN SYSTEM TOKENS
 * Source of truth: /DESIGN.md (Vercel Geist system adapted cleanly for Arete web & mobile).
 */
export const DESIGN_SYSTEM_STATUS = {
  designMdPresent: true,
  status: 'aligned_to_design_md' as const,
  source: 'DESIGN.md',
  note: 'Design tokens synchronized with DESIGN.md (Geist Sans / Geist Mono, ink/canvas/hairline system).',
} as const;

export type ThemeScheme = 'light' | 'dark';

export const LIGHT_COLORS = {
  primary: '#171717',
  onPrimary: '#ffffff',
  ink: '#171717',
  body: '#4d4d4d',
  mute: '#8f8f8f',
  faint: '#a1a1a1',
  hairline: '#ebebeb',
  hairlineSoft: '#f2f2f2',
  canvas: '#fafafa',
  canvasElevated: '#ffffff',
  link: '#0070f3',
  linkDeep: '#0761d1',
  linkSoft: '#d3e5ff',
  error: '#ee0000',
  errorDeep: '#c50000',
  errorSoft: '#fef2f2',
  warning: '#f5a623',
  warningSoft: '#ffefcf',
  warningDeep: '#ab570a',
  violet: '#7928ca',
  violetSoft: '#d8ccf1',
  cyan: '#50e3c2',
  cyanSoft: '#aaffec',
  pink: '#ff0080',
  magenta: '#eb367f',
  gradientDevelopStart: '#007cf0',
  gradientDevelopEnd: '#00dfd8',
  gradientPreviewStart: '#7928ca',
  gradientPreviewEnd: '#ff0080',
  gradientShipStart: '#ff4d4d',
  gradientShipEnd: '#f9cb28',
} as const;

export type ThemeColors = { [K in keyof typeof LIGHT_COLORS]: string };

export const DARK_COLORS: ThemeColors = {
  primary: '#ededed',
  onPrimary: '#0a0a0a',
  ink: '#ededed',
  body: '#a3a3a3',
  mute: '#888888',
  faint: '#737373',
  hairline: '#262626',
  hairlineSoft: '#191919',
  canvas: '#000000',
  canvasElevated: '#111111',
  link: '#3b9eff',
  linkDeep: '#60a5fa',
  linkSoft: '#0c2240',
  error: '#ff4d4d',
  errorDeep: '#fca5a5',
  errorSoft: '#2a0b0e',
  warning: '#f5a623',
  warningSoft: '#2b1e06',
  warningDeep: '#fbbf24',
  violet: '#a855f7',
  violetSoft: '#26123d',
  cyan: '#50e3c2',
  cyanSoft: '#062e26',
  pink: '#ff4d94',
  magenta: '#eb367f',
  gradientDevelopStart: '#007cf0',
  gradientDevelopEnd: '#00dfd8',
  gradientPreviewStart: '#7928ca',
  gradientPreviewEnd: '#ff0080',
  gradientShipStart: '#ff4d4d',
  gradientShipEnd: '#f9cb28',
};

export function getThemeColors(scheme: ThemeScheme): ThemeColors {
  return scheme === 'dark' ? DARK_COLORS : LIGHT_COLORS;
}

export const DESIGN_TOKENS = {
  colors: LIGHT_COLORS,
  typography: {
    displayXl: { fontSize: 48, fontWeight: '600' as const, lineHeight: 48, letterSpacing: -2.4 },
    headingLg: { fontSize: 32, fontWeight: '600' as const, lineHeight: 40, letterSpacing: -1.28 },
    headingMd: { fontSize: 20, fontWeight: '600' as const, lineHeight: 28, letterSpacing: -0.4 },
    labelSm: { fontSize: 14, fontWeight: '500' as const, lineHeight: 20, letterSpacing: -0.28 },
    monoEyebrow: { fontSize: 12, fontWeight: '500' as const, lineHeight: 16, letterSpacing: 0 },
    bodyLg: { fontSize: 16, fontWeight: '400' as const, lineHeight: 24, letterSpacing: 0 },
    bodyMd: { fontSize: 14, fontWeight: '400' as const, lineHeight: 20, letterSpacing: 0 },
    bodySm: { fontSize: 12, fontWeight: '400' as const, lineHeight: 16, letterSpacing: 0 },
    buttonLg: { fontSize: 16, fontWeight: '500' as const, lineHeight: 20, letterSpacing: 0 },
    buttonMd: { fontSize: 14, fontWeight: '500' as const, lineHeight: 20, letterSpacing: 0 },
    code: { fontSize: 14, fontWeight: '400' as const, lineHeight: 20, letterSpacing: 0 },
  },
  rounded: {
    none: 0,
    sm: 6,
    md: 12,
    lg: 16,
    pillCategory: 64,
    pill: 100,
    full: 9999,
  },
  spacing: {
    xxs: 4,
    xs: 8,
    sm: 12,
    md: 16,
    lg: 24,
    xl: 32,
    '2xl': 40,
    '3xl': 64,
    '4xl': 96,
    section: 128,
  },
} as const;
