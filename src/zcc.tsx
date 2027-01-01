export const ZCC = {
  fmt: {
    num(v: number | string | null | undefined): string {
      if (v === null || v === undefined) return '—';
      return Number(v).toLocaleString('en-US');
    },
    money(v: number | string | null | undefined, dp: number): string {
      if (v === null || v === undefined) return '—';
      const dollars = Number(v);
      if (dp === 0) return '$' + dollars.toLocaleString('en-US');
      return '$' + dollars.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
    },
    pct(v: number | string | null | undefined, dp: number): string {
      if (v === null || v === undefined) return '—';
      return Number(v).toFixed(dp || 1) + '%';
    },
  },

  frag: {
    badge(label: string, kind: string, size: string): string {
      return '<span class="zc-badge ' + kind + ' ' + size + '">' + label + '</span>';
    },

    avatar(initials: string, hue: string, size: string): string {
      return '<div class="zc-avatar ' + size + '" style="background-color: #F3F4F6">' + initials + '</div>';
    },
  },

  NAV: [],
  flatNav: [],
  mobileNavIds: [],

  state: {
    route: 'overview',
    theme: 'dark',
    sidebar: 'expanded',
    sampleNotice: true,
    toast: null,
  },

  go(route: string): void {
    this.state.route = route;
  },

  icon(name: string, className: string): string {
    return '<use href="#i-' + name + '" class="' + className + '">';
  },

  screens: {} as Record<string, unknown>,
  
  registerScreen(route: string, config: unknown): void {
    this.screens[route] = config;
  },
};

declare global {
  interface Window {
    ZCC: typeof ZCC;
  }
}

if (typeof window !== 'undefined') {
  window.ZCC = ZCC;
}
