import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class FastForwardDto {
  @ApiPropertyOptional({ description: 'Số giờ tua: đẩy lùi các hạn (khiếu nại, trả nốt, phản hồi, SLA, 24 giờ chọn phương án)' })
  @IsOptional() @IsInt() @Min(0) @Max(24 * 30)
  hours?: number;

  @ApiPropertyOptional({ description: 'Số ngày tua: đẩy lùi ngày bắt đầu và kết thúc thuê để giả lập quá hạn trả' })
  @IsOptional() @IsInt() @Min(0) @Max(60)
  days?: number;
}
