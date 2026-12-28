import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AccessTokenGuard, AuthenticatedRequest } from '../auth/guards/access-token.guard';
import { AcceptInviteDto, ChangesDto, CreateTripDto, FindInviteDto, InviteDto, SinceDto } from './trips.dto';
import { TripsService } from './trips.service';

@ApiTags('trips')
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller('trips')
export class TripsController {
  constructor(private readonly trips: TripsService) {}

  @Post()
  @ApiOperation({ summary: 'Upload a trip made on a phone' })
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateTripDto) {
    return this.trips.create(req.authUserId, dto);
  }

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.trips.list(req.authUserId);
  }

  @Get(':id/changes')
  changes(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Query() query: SinceDto) {
    return this.trips.changes(req.authUserId, id, query.since);
  }

  @Post(':id/changes')
  @HttpCode(200)
  push(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: ChangesDto) {
    return this.trips.push(req.authUserId, id, dto);
  }

  @Get(':id/history')
  history(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.trips.history(req.authUserId, id);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.trips.remove(req.authUserId, id);
  }

  @Delete(':id/members/:memberId')
  @HttpCode(204)
  removeMember(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Param('memberId') memberId: string) {
    return this.trips.removeMember(req.authUserId, id, memberId);
  }

  @Post(':id/invites')
  invite(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: InviteDto) {
    return this.trips.invite(req.authUserId, id, dto.email);
  }

  @Get(':id/invites')
  invites(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.trips.invites(req.authUserId, id);
  }

  @Delete(':id/invites/:inviteId')
  @HttpCode(204)
  revoke(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Param('inviteId') inviteId: string) {
    return this.trips.revoke(req.authUserId, id, inviteId);
  }
}

@ApiTags('trips')
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller('trip-invites')
export class TripInvitesController {
  constructor(private readonly trips: TripsService) {}

  @Get()
  @ApiOperation({ summary: 'Invitations sent to my email' })
  mine(@Req() req: AuthenticatedRequest) {
    return this.trips.mine(req.authUserId);
  }

  @Post('preview')
  @HttpCode(200)
  preview(@Req() req: AuthenticatedRequest, @Body() dto: FindInviteDto) {
    return this.trips.preview(req.authUserId, dto);
  }

  @Post('accept')
  @HttpCode(200)
  accept(@Req() req: AuthenticatedRequest, @Body() dto: AcceptInviteDto) {
    return this.trips.accept(req.authUserId, dto);
  }

  @Delete(':inviteId')
  @HttpCode(204)
  decline(@Req() req: AuthenticatedRequest, @Param('inviteId') inviteId: string) {
    return this.trips.decline(req.authUserId, inviteId);
  }
}
