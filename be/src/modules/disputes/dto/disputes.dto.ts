import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DisputeScenario } from '@prisma/client';
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsNotEmpty, IsNumber, IsOptional, IsPositive, IsString, MaxLength } from 'class-validator';

export class OpenDisputeDto {
  @ApiProperty({ enum: DisputeScenario }) @IsEnum(DisputeScenario)
  scenario!: DisputeScenario;

  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(2000)
  statement!: string;

  @ApiProperty({ type: [String], description: 'Ít nhất 1 ảnh bằng chứng' })
  @IsArray() @ArrayMaxSize(10) @IsString({ each: true })
  photoUrls!: string[];

  @ApiPropertyOptional({ description: 'VND bên khiếu nại yêu cầu' })
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive()
  requestedAmount?: number;
}

export class SubmitDisputeDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(2000)
  statement!: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true })
  photoUrls?: string[];

  @ApiPropertyOptional({ description: 'Bên bị khiếu nại đồng ý với số tiền yêu cầu' })
  @IsOptional() @IsBoolean()
  agrees?: boolean;

  @ApiPropertyOptional({ description: 'Số tiền bên này đề xuất' })
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive()
  amount?: number;
}
