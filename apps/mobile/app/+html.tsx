import { ScrollViewStyleReset } from 'expo-router/html';
import type { ReactNode } from 'react';

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('arete-theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark');}}catch(e){}})();`;

export default function Root({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <ScrollViewStyleReset />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <style dangerouslySetInnerHTML={{ __html: shellBackground }} />
      </head>
      <body>{children}</body>
    </html>
  );
}

const shellBackground = `
body {
  background-color: #fafafa;
  color: #171717;
  color-scheme: light;
}
html.dark,
html.dark body {
  background-color: #000000;
  color: #ededed;
  color-scheme: dark;
}
`;
