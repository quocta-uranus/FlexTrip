import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AccessTokenGuard } from '../auth/guards/access-token.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { DevToolsService } from './dev-tools.service';
import { FastForwardDto } from './dev-tools.dto';

@ApiTags('dev-tools')
@ApiBearerAuth()
@UseGuards(AccessTokenGuard, RolesGuard)
@Roles(Role.ADMIN)
@Controller('dev')
export class DevToolsController {
  constructor(private readonly svc: DevToolsService) {}

  @Get('status')
  @ApiOperation({ summary: 'DEMO: công cụ demo có đang bật không' })
  status() {
    return { enabled: this.svc.isEnabled() };
  }

  @Post('bookings/:id/settle-now')
  @HttpCode(200)
  @ApiOperation({ summary: 'DEMO: chia tiền và hoàn cọc ngay, không chờ hết cửa sổ khiếu nại' })
  settleNow(@Param('id') id: string) {
    return this.svc.settleNow(id);
  }

  @Post('bookings/:id/fast-forward')
  @HttpCode(200)
  @ApiOperation({ summary: 'DEMO: tua thời gian của một đơn (chỉ khi DEMO_TOOLS=true)' })
  fastForward(@Param('id') id: string, @Body() dto: FastForwardDto) {
    return this.svc.fastForward(id, dto);
  }
}
