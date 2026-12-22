import { Body, Controller, Get, HttpCode, Param, Post, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { AccessTokenGuard, AuthenticatedRequest } from '../auth/guards/access-token.guard';
import { requestContext } from '../../common/request-context';
import { DisputesService } from './disputes.service';
import { OpenDisputeDto, SubmitDisputeDto } from './dto/disputes.dto';

@ApiTags('disputes')
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller()
export class DisputesController {
  constructor(private readonly svc: DisputesService) {}

  @Post('bookings/:bookingId/disputes')
  @ApiOperation({ summary: 'DISP-01: Traveler hoặc Provider khiếu nại một đơn thuê' })
  open(@Param('bookingId') bookingId: string, @Body() dto: OpenDisputeDto, @Req() req: AuthenticatedRequest) {
    return this.svc.open(req.authUserId, bookingId, dto, requestContext(req));
  }

  @Get('bookings/:bookingId/disputes')
  @ApiOperation({ summary: 'DISP-02: Tranh chấp của một đơn thuê (chỉ hai bên)' })
  forBooking(@Param('bookingId') bookingId: string, @Req() req: AuthenticatedRequest) {
    return this.svc.forBooking(req.authUserId, bookingId);
  }

  @Post('disputes/:id/submissions')
  @HttpCode(200)
  @ApiOperation({ summary: 'DISP-03: Nộp lời khai và ảnh cho tranh chấp' })
  submit(@Param('id') id: string, @Body() dto: SubmitDisputeDto, @Req() req: AuthenticatedRequest) {
    return this.svc.submit(req.authUserId, id, dto, requestContext(req));
  }

  @Post('disputes/:id/pay-excess')
  @HttpCode(200)
  @ApiOperation({ summary: 'Traveler trả khoản bồi thường vượt cọc bằng ví' })
  payExcess(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.svc.payExcess(req.authUserId, id, requestContext(req));
  }

  @Post('disputes/upload-evidence')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Tải một ảnh bằng chứng tranh chấp, trả về URL' })
  uploadEvidence(@UploadedFile() file: Express.Multer.File) {
    return this.svc.uploadEvidence(file);
  }
}
