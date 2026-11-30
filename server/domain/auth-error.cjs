// Copyright (c) 2026 HeiuNG. All Rights Reserved.
'use strict';

class AuthError extends Error {
  constructor(code, message, status = 401, retryAfter = undefined) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

module.exports = { AuthError };
