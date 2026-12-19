'use client';

import { ShieldAlert } from 'lucide-react';
import { PhotoUploadGrid } from './PhotoUploadGrid';

export type IdDocumentType = 'NATIONAL_ID' | 'PASSPORT';

interface IdCaptureStepProps {
  idPhotoUrls: string[];
  idDocumentType: IdDocumentType;
  onIdPhotosChange: (urls: string[]) => void;
  onDocumentTypeChange: (type: IdDocumentType) => void;
  disabled?: boolean;
}

const DOC_TYPES: Array<{ value: IdDocumentType; label: string }> = [
  { value: 'NATIONAL_ID', label: 'CCCD / CMND' },
  { value: 'PASSPORT', label: 'Hộ chiếu' },
];

export function IdCaptureStep({
  idPhotoUrls,
  idDocumentType,
  onIdPhotosChange,
  onDocumentTypeChange,
  disabled = false,
}: IdCaptureStepProps) {
  // CCCD có hai mặt nên cần tối thiểu 2 ảnh; hộ chiếu chỉ một trang. Cho thêm ảnh thứ ba (cầm giấy tờ) khi cần.
  const minPhotos = idDocumentType === 'PASSPORT' ? 1 : 2;

  return (
    <div className="space-y-4">
      {/* Security notice */}
      <div
        className="flex items-start gap-3 rounded-xl border p-4 text-sm"
        style={{ borderColor: '#bfdbfe', background: '#eff6ff' }}
      >
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" style={{ color: '#1d4ed8' }} />
        <div style={{ color: '#1e40af' }}>
          <p className="font-semibold">Xác minh danh tính khách thuê</p>
          <p className="mt-0.5 text-xs">
            Chụp ảnh CCCD/Hộ chiếu của khách thuê đang cầm. Ảnh được mã hóa và chỉ dùng để giải quyết tranh chấp.
            Sẽ tự động xóa sau 90 ngày kể từ khi kết thúc thuê.
          </p>
        </div>
      </div>

      {/* Document type selector */}
      <div>
        <p className="mb-2 text-sm font-medium" style={{ color: '#0f1729' }}>Loại giấy tờ</p>
        <div className="flex gap-2">
          {DOC_TYPES.map((t) => (
            <button
              key={t.value}
              type="button"
              disabled={disabled}
              onClick={() => onDocumentTypeChange(t.value)}
              className="rounded-xl border px-4 py-2 text-sm font-medium transition"
              style={
                idDocumentType === t.value
                  ? { background: '#2a7bd9', color: '#fff', borderColor: '#2a7bd9' }
                  : { borderColor: '#DCEFFB', color: '#5a6b85' }
              }
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <p className="text-xs" style={{ color: '#5a6b85' }}>
        {idDocumentType === 'PASSPORT'
          ? 'Chụp trang có ảnh và thông tin của hộ chiếu.'
          : 'Chụp mặt trước và mặt sau của CCCD / CMND. Có thể thêm 1 ảnh khách cầm giấy tờ (tối đa 3 ảnh).'}
      </p>
      <PhotoUploadGrid
        photos={idPhotoUrls}
        onChange={onIdPhotosChange}
        minCount={minPhotos}
        maxCount={3}
        label="Ảnh CCCD / Hộ chiếu"
        disabled={disabled}
      />

      {idPhotoUrls.length > 0 && idPhotoUrls.length < minPhotos && (
        <p className="text-xs" style={{ color: '#c2410c' }}>
          CCCD cần chụp cả mặt trước và mặt sau.
        </p>
      )}
    </div>
  );
}
