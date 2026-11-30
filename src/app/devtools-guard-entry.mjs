// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import { isDemoMode } from './config.js';
import { installDevToolsGuard } from './devtools-guard.mjs';
import { initPolicyToc } from '../components/policy-toc.mjs';

if (!isDemoMode) {
  installDevToolsGuard();
}
initPolicyToc();
