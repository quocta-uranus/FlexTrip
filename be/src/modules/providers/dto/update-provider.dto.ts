import { ApiPropertyOptional } from '@nestjs/swagger';
import { ShopCategory } from '@prisma/client';
import { ArrayMaxSize, IsArray, IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateProviderDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(100)
  shopName?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(100)
  ownerName?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20)
  phone?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000)
  bio?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500)
  avatarUrl?: string;

  @ApiPropertyOptional({ enum: ShopCategory }) @IsOptional() @IsEnum(ShopCategory)
  category?: ShopCategory;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300)
  pickupAddress?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50)
  responseHours?: string;

  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(8) @IsString({ each: true }) @MaxLength(60, { each: true })
  highlights?: string[];

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100)
  payoutMethod?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50)
  bankAccount?: string;
}
