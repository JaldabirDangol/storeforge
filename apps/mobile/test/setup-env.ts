// Runs before each test file: build-time variables the app reads (src/config/env.ts).
process.env.EXPO_PUBLIC_API_URL = 'https://api.example.com';
process.env.EXPO_PUBLIC_STORE_ID = '11111111-2222-4333-8444-555555555555';
process.env.EXPO_PUBLIC_STORE_URL = 'https://shop.example.com';
