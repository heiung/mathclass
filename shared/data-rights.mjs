// Copyright (c) 2026 HeiuNG. All Rights Reserved.
export const DATA_RIGHTS_TYPES = Object.freeze({
  profile_correction: Object.freeze({
    id: 'profile_correction',
    label: 'Chỉnh sửa hồ sơ / đổi lớp / liên kết phụ huynh',
    shortLabel: 'Chỉnh sửa hồ sơ',
    slaDays: 10,
    slaLabel: '10 ngày',
    requiresImpactAck: false
  }),
  withdraw_consent: Object.freeze({
    id: 'withdraw_consent',
    label: 'Rút lại sự đồng ý / Hạn chế xử lý dữ liệu',
    shortLabel: 'Rút đồng ý / Hạn chế',
    slaDays: 15,
    slaLabel: '15 ngày',
    requiresImpactAck: true
  }),
  delete_account: Object.freeze({
    id: 'delete_account',
    label: 'Xóa tài khoản và dữ liệu cá nhân',
    shortLabel: 'Xóa dữ liệu cá nhân',
    slaDays: 20,
    slaLabel: '20 ngày',
    requiresImpactAck: true
  })
});

export const DATA_RIGHTS_TYPE_LIST = Object.freeze(Object.values(DATA_RIGHTS_TYPES));

export const DATA_RIGHTS_STATUS_LABELS = Object.freeze({
  pending: 'Đang chờ xử lý',
  approved: 'Đã hoàn tất',
  rejected: 'Từ chối / Cần bổ sung',
  cancelled: 'Đã hủy'
});

export function getDataRightsTypeSpec(type) {
  const key = typeof type === 'string' ? type.trim() : '';
  return Object.hasOwn(DATA_RIGHTS_TYPES, key) ? DATA_RIGHTS_TYPES[key] : null;
}

export function formatRequestCode(id = '') {
  const clean = String(id || '').replace(/^dr_/i, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return clean ? `DR-${clean.slice(0, 6)}` : 'DR-MC';
}

export function buildExportFilename(uid = '', nowMs = Date.now()) {
  const cleanUid = String(uid || 'member').replace(/[^A-Za-z0-9]/g, '').slice(0, 6) || 'member';
  const date = new Date(Number.isFinite(nowMs) ? nowMs : Date.now());
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `du-lieu-ca-nhan-mc-${cleanUid}-${y}${m}${d}.json`;
}

export function validateDataRightsInput({
  requestType = '',
  details = '',
  confirmImpact = false,
  isAdminAccount = false
} = {}) {
  const spec = getDataRightsTypeSpec(requestType);
  if (!spec) {
    return { valid: false, error: 'Loại yêu cầu quyền dữ liệu cá nhân không hợp lệ.' };
  }
  if (isAdminAccount && spec.requiresImpactAck) {
    return {
      valid: false,
      error: 'Tài khoản Quản trị viên hệ thống không thể tự khóa hoặc xóa để đảm bảo vận hành lớp học.'
    };
  }
  const cleanDetails = String(details ?? '').trim();
  if (cleanDetails.length < 5 || cleanDetails.length > 2000) {
    return {
      valid: false,
      error: 'Vui lòng mô tả cụ thể nội dung hoặc lý do yêu cầu (từ 5 đến 2.000 ký tự).'
    };
  }
  if (spec.requiresImpactAck && confirmImpact !== true) {
    return {
      valid: false,
      error: 'Vui lòng đánh dấu xác nhận đã hiểu hệ quả chấm dứt truy cập lớp học trước khi gửi yêu cầu.'
    };
  }
  return {
    valid: true,
    error: '',
    spec,
    requestType: spec.id,
    details: cleanDetails
  };
}

export function isMissingDataRightsTableError(err) {
  if (!err) return false;
  const code = String(err.code || '').trim().toUpperCase();
  const text = `${err.message || ''} ${err.details || ''} ${err.hint || ''}`.toLowerCase();
  if (code === '42P01' || code === 'PGRST205') return true;
  return (
    text.includes('mc_data_rights_requests') &&
    (text.includes('does not exist') || text.includes('schema cache') || text.includes('could not find'))
  );
}
