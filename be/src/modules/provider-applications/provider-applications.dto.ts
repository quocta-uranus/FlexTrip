import { IsEmail, IsIn, IsNotEmpty, IsOptional, IsString, IsArray, MinLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SUPPORTED_CITIES } from '../../common/supported-cities';

export class CreateProviderApplicationDto {
  @ApiProperty() @IsString() @IsNotEmpty() name: string;
  @ApiProperty() @IsString() @IsNotEmpty() phone: string;
  @ApiProperty() @IsEmail() email: string;
  @ApiProperty({ enum: SUPPORTED_CITIES }) @IsIn(SUPPORTED_CITIES, { message: 'FlexTrip hiện chỉ hoạt động tại Hà Nội, Đà Nẵng và TP. Hồ Chí Minh' }) city: string;
  @ApiProperty({ type: [String] }) @IsArray() @IsString({ each: true }) categories: string[];
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
}

export class RejectApplicationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() adminNote?: string;
}
