/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // NeuralEdge Design System
        bg: {
          deep:    '#0D0F14',
          surface: '#13161D',
          raised:  '#1B1F2A',
          overlay: '#21263300',
        },
        border: {
          DEFAULT: '#252A36',
          subtle:  '#1D2230',
          strong:  '#363D50',
        },
        text: {
          primary:   '#E4E8F0',
          secondary: '#8A90A0',
          muted:     '#4E5566',
          inverse:   '#0D0F14',
        },
        accent: {
          DEFAULT: '#5E9BFF',
          hover:   '#7BB0FF',
          pressed: '#4A85F0',
          subtle:  '#5E9BFF1A',
        },
        success: { DEFAULT: '#4ADE80', subtle: '#4ADE8020' },
        warning: { DEFAULT: '#FBBF24', subtle: '#FBBF2420' },
        error:   { DEFAULT: '#F87171', subtle: '#F8717120' },
        info:    { DEFAULT: '#22D3EE', subtle: '#22D3EE20' },
        fpga:    { DEFAULT: '#A78BFA', subtle: '#A78BFA20' },
        model:   { DEFAULT: '#34D399', subtle: '#34D39920' },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'Consolas', 'monospace'],
      },
      fontSize: {
        'xs':   ['11px', '1.4'],
        'sm':   ['12px', '1.4'],
        'base': ['13px', '1.5'],
        'md':   ['14px', '1.5'],
        'lg':   ['16px', '1.4'],
        'xl':   ['20px', '1.3'],
        '2xl':  ['26px', '1.2'],
      },
      spacing: {
        'px': '1px',
        '0.5': '2px',
        '1': '4px',
        '2': '8px',
        '3': '12px',
        '4': '16px',
        '6': '24px',
        '8': '32px',
      },
      animation: {
        'pulse-subtle': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'fade-in': 'fadeIn 150ms ease-out',
        'slide-up': 'slideUp 180ms ease-out',
        'slide-in': 'slideIn 180ms ease-out',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        slideIn: {
          '0%': { opacity: '0', transform: 'translateX(-8px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
      },
    },
  },
  plugins: [],
};
