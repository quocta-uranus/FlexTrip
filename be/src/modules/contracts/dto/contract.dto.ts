import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class ProviderSignDto {
  @ApiPropertyOptional({ description: 'Ghi chú tình trạng sản phẩm khi giao' })
  @IsOptional() @IsString()
  conditionNoteOverride?: string;
}

export class SignContractDto {
  @ApiPropertyOptional({ description: 'Ảnh chữ ký tay dạng data URL PNG; bắt buộc với hợp đồng v2' })
  @IsOptional() @IsString() @MaxLength(200_000)
  signatureImage?: string;
}

export class InsuranceOptInDto {
  @ApiPropertyOptional()
  @IsOptional() @IsBoolean()
  insuranceOptIn?: boolean;

  @ApiPropertyOptional()
  @IsOptional() @IsString()
  insuranceRef?: string;
}

export class CheckinDto {
  @ApiPropertyOptional({ description: 'URL ảnh CCCD/Passport của traveler (sẽ được mã hóa phía BE)' })
  @IsOptional() @IsString() @MinLength(10)
  idDocumentUrl?: string;

  @ApiPropertyOptional({ enum: ['NATIONAL_ID', 'PASSPORT'] })
  @IsOptional() @IsEnum(['NATIONAL_ID', 'PASSPORT'])
  idDocumentType?: 'NATIONAL_ID' | 'PASSPORT';

  @ApiPropertyOptional({ description: 'Ghi chú tình trạng thiết bị lúc giao' })
  @IsOptional() @IsString() @MaxLength(1000)
  note?: string;

  @ApiProperty({ description: 'Danh sách URL ảnh tình trạng trước khi giao (≥3 ảnh)', isArray: true })
  @IsArray() @IsString({ each: true })
  checkInPhotos: string[];
}

export class CheckoutDto {
  @ApiProperty({ description: 'URL ảnh trả đồ (≥1)', isArray: true })
  @IsArray() @IsString({ each: true })
  photos: string[];

  @ApiPropertyOptional({ description: 'Ghi chú tình trạng khi nhận lại (provider) hoặc khi trả (traveler)' })
  @IsOptional() @IsString()
  note?: string;

  @ApiPropertyOptional({ description: '"complete" → hoàn thành, "dispute" → báo hư hỏng' })
  @IsOptional() @IsEnum(['complete', 'dispute'])
  action?: 'complete' | 'dispute';
}

export interface PenaltyRule {
  item: string;
  description: string;
  minAmount: number;
  maxAmount: number;
}

export class AcknowledgeHandoverDto {
  @ApiProperty({ description: 'true = đúng như mô tả, false = có sai lệch' })
  @IsBoolean()
  matches: boolean;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000)
  note?: string;

  @ApiPropertyOptional({ isArray: true, description: 'Ảnh sai lệch, bắt buộc khi matches = false' })
  @IsOptional() @IsArray() @IsString({ each: true })
  photos?: string[];
}
