import React, { createContext, useContext } from 'react';
import { useWindowDimensions } from 'react-native';

export type ViewportTier = 'mobile' | 'tablet' | 'compactDesktop' | 'fullDesktop';

export const BREAKPOINTS = {
  tablet: 768,
  desktop: 1024,
  fullDesktop: 1280,
  largeDesktop: 1600,
} as const;

export interface ResponsiveMetrics {
  width: number;
  height: number;
  tier: ViewportTier;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isCompactDesktop: boolean;
  isFullDesktop: boolean;
  isLargeDesktop: boolean;
  /** Width of the persistent desktop sidebar when visible. */
  sidebarWidth: number;
  /** Approximate content viewport width available to the active screen. */
  contentWidth: number;
  /** Fluid horizontal page padding scaled across mobile -> tablet -> desktop. */
  pagePaddingX: number;
  /** Fluid top page padding scaled across breakpoints. */
  pagePaddingTop: number;
}

export function useResponsiveLayout(): ResponsiveMetrics {
  const { width, height } = useWindowDimensions();

  const isMobile = width < BREAKPOINTS.tablet;
  const isTablet = width >= BREAKPOINTS.tablet && width < BREAKPOINTS.desktop;
  const isDesktop = width >= BREAKPOINTS.desktop;
  const isCompactDesktop = width >= BREAKPOINTS.desktop && width < BREAKPOINTS.fullDesktop;
  const isFullDesktop = width >= BREAKPOINTS.fullDesktop;
  const isLargeDesktop = width >= BREAKPOINTS.largeDesktop;

  const tier: ViewportTier = isMobile
    ? 'mobile'
    : isTablet
    ? 'tablet'
    : isCompactDesktop
    ? 'compactDesktop'
    : 'fullDesktop';

  const sidebarWidth = isDesktop ? (isFullDesktop ? 236 : 208) : 0;
  const contentWidth = Math.max(320, width - sidebarWidth);

  const pagePaddingX = isMobile ? 16 : isTablet ? 24 : isCompactDesktop ? 32 : 40;
  const pagePaddingTop = isMobile ? 20 : isTablet ? 24 : 32;

  return {
    width,
    height,
    tier,
    isMobile,
    isTablet,
    isDesktop,
    isCompactDesktop,
    isFullDesktop,
    isLargeDesktop,
    sidebarWidth,
    contentWidth,
    pagePaddingX,
    pagePaddingTop,
  };
}

interface DesktopNavContextValue {
  hasSidebar: boolean;
}

const DesktopNavContext = createContext<DesktopNavContextValue>({ hasSidebar: false });

export function DesktopNavProvider({
  hasSidebar,
  children,
}: {
  hasSidebar: boolean;
  children: React.ReactNode;
}) {
  return React.createElement(DesktopNavContext.Provider, { value: { hasSidebar } }, children);
}

export function useDesktopNav(): DesktopNavContextValue {
  return useContext(DesktopNavContext);
}
