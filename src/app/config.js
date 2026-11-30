// Copyright (c) 2026 HeiuNG. All Rights Reserved.

import { BASE_PATH } from '../lib/base-path.mjs';

const readEnv = (globalVal, envKey, fallback = '') => {
  if (globalVal !== undefined && globalVal !== null) return String(globalVal);
  if (typeof globalThis !== 'undefined' && globalThis.process?.env?.[envKey]) {
    return String(globalThis.process.env[envKey]);
  }
  return fallback;
};

export const firebaseConfig = Object.freeze({
  apiKey: readEnv(typeof __MC_FIREBASE_API_KEY__ !== 'undefined' ? __MC_FIREBASE_API_KEY__ : undefined, 'VITE_FIREBASE_API_KEY'),
  authDomain: readEnv(typeof __MC_FIREBASE_AUTH_DOMAIN__ !== 'undefined' ? __MC_FIREBASE_AUTH_DOMAIN__ : undefined, 'VITE_FIREBASE_AUTH_DOMAIN'),
  projectId: readEnv(typeof __MC_FIREBASE_PROJECT_ID__ !== 'undefined' ? __MC_FIREBASE_PROJECT_ID__ : undefined, 'VITE_FIREBASE_PROJECT_ID'),
  appId: readEnv(typeof __MC_FIREBASE_APP_ID__ !== 'undefined' ? __MC_FIREBASE_APP_ID__ : undefined, 'VITE_FIREBASE_APP_ID')
});

// Chỉ dùng endpoint công khai. Không đóng gói bí mật máy chủ vào frontend.
export const apiBase = readEnv(typeof __MC_API_BASE__ !== 'undefined' ? __MC_API_BASE__ : undefined, 'VITE_API_BASE');
export const appUrl = readEnv(typeof __MC_APP_URL__ !== 'undefined' ? __MC_APP_URL__ : undefined, 'VITE_APP_URL', 'https://mathcenter.example.com');
export const supportEmail = readEnv(typeof __MC_SUPPORT_EMAIL__ !== 'undefined' ? __MC_SUPPORT_EMAIL__ : undefined, 'VITE_SUPPORT_EMAIL', 'lienhe@example.com');
export const basePath = BASE_PATH;

// Tự động bật chế độ Demo localStorage khi chưa cấu hình backend/Firebase thật.
export const isDemoMode = !apiBase || !firebaseConfig.apiKey;
