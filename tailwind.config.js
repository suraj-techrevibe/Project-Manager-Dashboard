import defaultTheme from 'tailwindcss/defaultTheme';
import forms from '@tailwindcss/forms';

/** @type {import('tailwindcss').Config} */
export default {
    content: [
        './vendor/laravel/framework/src/Illuminate/Pagination/resources/views/*.blade.php',
        './storage/framework/views/*.php',
        './resources/views/**/*.blade.php',
        './resources/js/**/*.tsx',
    ],

    theme: {
        extend: {
            // Warm cream neutrals in place of the cool greys, everywhere slate or gray is used.
            colors: Object.fromEntries(['slate', 'gray'].map((name) => [name, {
                50: '#faf7f0', 100: '#f4eee2', 200: '#e8dfcd', 300: '#d5c9b1', 400: '#a2957d', 500: '#776c59',
                600: '#5b5243', 700: '#453e33', 800: '#2e2922', 900: '#211d17', 950: '#14110d',
            }])),
            // Type scale: four sizes only (12 meta, 14 body, 16 heading, 24 numbers and titles).
            fontSize: {
                xs: ['0.75rem', '1rem'], sm: ['0.875rem', '1.25rem'], base: ['1rem', '1.5rem'], lg: ['1rem', '1.5rem'],
                xl: ['1.5rem', '2rem'], '2xl': ['1.5rem', '2rem'], '3xl': ['1.5rem', '2rem'], '4xl': ['1.5rem', '2rem'],
            },
            // 8-point grid (with 4px half steps): the in-between steps snap to it.
            spacing: { '0.5': '0.25rem', '1.5': '0.5rem', '2.5': '0.75rem', '3.5': '1rem' },
            fontFamily: {
                sans: ['Inter', ...defaultTheme.fontFamily.sans],
            },
        },
    },

    plugins: [forms],
};
