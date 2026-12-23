import {themes as prismThemes} from 'prism-react-renderer';
import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';
import {remarkVersionPlaceholder} from 'duckfn-docs-kit/remark';
import {remarkMermaid} from 'duckfn-docs-kit/mermaid/remark';
import {dfkExtensions} from 'duckfn-docs-kit/sql/extensions';
import {dfkTocToggle} from 'duckfn-docs-kit/toc-toggle/plugin';
import {EXTENSION_VERSION} from './extension-version';
import {rehypeColorSwatch} from 'duckfn-docs-kit/color-swatch/rehype';

// This runs in Node.js - Don't use client-side code here (browser APIs, JSX...)

// Same scaffold as duckfn-kuva/docs: only the project-specific values below
// (REPO_URL, title/tagline, baseUrl, navbar/footer links) differ.
const REPO_URL = 'https://github.com/shijianjs/localai-unlimited-svg';

// GitHub Pages serves a project site from a sub-path (https://<owner>.github.io/<repo>),
// so `url`/`baseUrl` are injected by the workflow (see ../.github/workflows/DeployDocs.yml).
// The values below are local-development fallbacks.
const url = process.env.DOCS_URL ?? 'http://localhost:3000';
const baseUrl = process.env.DOCS_BASE_URL ?? '/localai-unlimited-svg/';

const config: Config = {
  title: 'localai-unlimited-svg',
  tagline: 'Unlimited-SVG in LocalAI',
  favicon: 'img/logo.svg',

  future: {
    v4: true,
  },

  url,
  baseUrl,

  onBrokenLinks: 'throw',

  // GitHub Pages serves `<path>/index.html` at `<path>/`, and 301-redirects `<path>` to `<path>/`.
  trailingSlash: true,

  // English is the source language; every page under docs/ can be translated under
  // i18n/zh-Hans/.
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'zh-Hans'],
    localeConfigs: {
      en: {label: 'English', direction: 'ltr', htmlLang: 'en'},
      'zh-Hans': {label: '简体中文', direction: 'ltr', htmlLang: 'zh-Hans'},
    },
  },

  // The home page reads this from `siteConfig.customFields`.
  customFields: {
    repoUrl: REPO_URL,
    extensionVersion: EXTENSION_VERSION,
  },

  presets: [
    [
      'classic',
      {
        docs: {
          sidebarPath: './sidebars.ts',
          remarkPlugins: [
            [remarkVersionPlaceholder, {version: EXTENSION_VERSION, placeholder: '{{EXTENSION_VERSION}}'}],
            remarkMermaid,
          ],
          rehypePlugins: [rehypeColorSwatch],
          editUrl: `${REPO_URL}/tree/main/docs/`,
          editLocalizedFiles: true,
        },
        blog: false,
        theme: {
          customCss: './src/css/custom.css',
        },
      } satisfies Preset.Options,
    ],
  ],

  // Client-side enhancements from duckfn-docs-kit: `dfkExtensions` registers the
  // `dfk-*` home-page elements (no DuckDB wasm preload for this project), and
  // `dfkTocToggle` injects the TOC collapse control.
  plugins: [
    dfkExtensions({allowUnsignedExtensions: true, preload: []}),
    dfkTocToggle(),
  ],

  // Local search: lunr index generated at build time, one per locale, no Algolia account.
  themes: [
    [
      '@easyops-cn/docusaurus-search-local',
      {
        language: ['en', 'zh'],
        highlightSearchTermsOnTargetPage: true,
        hashed: 'filename',
        indexBlog: false,
      },
    ],
  ],

  themeConfig: {
    docs: {
      sidebar: {
        hideable: true,
      },
    },
    image: 'img/logo.svg',
    colorMode: {
      respectPrefersColorScheme: true,
    },
    navbar: {
      hideOnScroll: true,
      title: 'localai-unlimited-svg',
      logo: {
        alt: 'localai-unlimited-svg logo',
        src: 'img/logo.svg',
      },
      items: [
        {
          type: 'docSidebar',
          sidebarId: 'userGuide',
          position: 'left',
          label: 'User guide',
        },
        {
          type: 'docSidebar',
          sidebarId: 'development',
          position: 'left',
          label: 'Development guide',
        },
        {
          type: 'localeDropdown',
          position: 'right',
        },
        {label: 'shijianjs', href: 'https://github.com/shijianjs', position: 'right'},
        {label: 'shijianjs.github.io', href: 'https://shijianjs.github.io', position: 'right'},
        {
          type: 'dropdown',
          label: 'Links',
          position: 'right',
          items: [
            {label: 'GitHub', href: REPO_URL},
            {label: 'Releases', href: `${REPO_URL}/releases`},
            {label: 'localai-cn-sources', href: 'https://github.com/shijianjs/localai-cn-sources'},
            {label: 'Unlimited-SVG', href: 'https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF'},
          ],
        },
      ],
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: 'User guide',
          items: [
            {label: 'Introduction', to: '/docs/intro'},
            {label: 'Installation', to: '/docs/user-guide/installation'},
            {label: 'Using the add-on', to: '/docs/user-guide/using'},
          ],
        },
        {
          title: 'Development guide',
          items: [
            {label: 'Quick start', to: '/docs/development/quick-start'},
            {label: 'Architecture', to: '/docs/development/architecture'},
            {label: 'Build and release', to: '/docs/development/build-and-release'},
          ],
        },
        {
          title: 'Links',
          items: [
            {label: 'GitHub', href: REPO_URL},
            {label: 'Releases', href: `${REPO_URL}/releases`},
            {label: 'Unlimited-SVG', href: 'https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF'},
          ],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} localai-unlimited-svg contributors. Built with Docusaurus.`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ['bash', 'yaml', 'json', 'python'],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
