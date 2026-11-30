// Copyright (c) 2026 HeiuNG. All Rights Reserved.
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const demand = (ok, status = 403, message = 'Không có quyền truy cập.') => {
  if (!ok) throw new ApiError(status, message);
};

export const id = value => {
  demand(typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value), 400, 'Mã không hợp lệ.');
  return value;
};

export const string = (value, max, empty = false) => {
  demand(typeof value === 'string' && value.length <= max && (empty || value.trim().length > 0), 400, 'Nội dung không hợp lệ.');
  return value.trim();
};

export const timestamp = value => {
  demand(Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000, 400, 'Thời gian không hợp lệ.');
  return value;
};
