import {
  ListingReadGuard,
  ListingReadRequest,
} from '../listing-access/listing-read.guard';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import * as XLSX from 'xlsx';
import { ListingsService } from './listings.service';
import {
  CreateListingDto,
  UpdateListingDto,
  FlagListingDto,
  AiSuggestDto,
  AiDescriptionDto,
  AiOptimizeDto,
  AiQualityDto,
  PublicListingsQueryDto,
} from './listings.dto';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import {
  AccessTokenGuard,
  AuthenticatedRequest,
} from '../auth/guards/access-token.guard';

@ApiTags('listings')
@Controller('listings')
export class ListingsController {
  constructor(private readonly svc: ListingsService) {}

  // ─── Public ───────────────────────────────────────────────────────────────

  @Get()
  @ApiOperation({ summary: 'Public: list active listings' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'category', required: false })
  @ApiQuery({ name: 'keyword', required: false })
  @ApiQuery({ name: 'location', required: false })
  findAll(@Query() query: PublicListingsQueryDto) {
    return this.svc.findAll(query);
  }

  @Get('locations')
  @ApiOperation({ summary: 'Public: location suggestions from active listings' })
  findLocations() {
    return this.svc.findLocations();
  }

  @Get('value-tiers')
  @ApiOperation({ summary: 'Public: ngưỡng phân mức giá trị thiết bị' })
  valueTiers() {
    return this.svc.valueTiers();
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(Role.PROVIDER)
  @ApiOperation({ summary: 'Provider: my listings' })
  findMine(
    @Req() req: AuthenticatedRequest,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.svc.findMyListings(req.authUserId, {
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get(':id/deposit-estimate')
  @ApiOperation({ summary: 'Public: cọc bảo đảm dự kiến cho một thiết bị' })
  @ApiQuery({ name: 'quantity', required: false, type: Number })
  depositEstimate(@Param('id') id: string, @Query('quantity') quantity?: string) {
    return this.svc.depositEstimate(id, Math.max(1, Math.floor(Number(quantity) || 1)));
  }

  @Get(':id/delivery-fee-estimate')
  @ApiOperation({ summary: 'Public: phí giao nhận & bảo hiểm dự kiến khi giao tận nơi' })
  @ApiQuery({ name: 'rental', required: false, type: Number })
  deliveryFeeEstimate(@Param('id') id: string, @Query('rental') rental?: string) {
    return this.svc.deliveryFeeEstimate(id, Math.max(0, Math.round(Number(rental) || 0)));
  }

  @Get(':id')
  @UseGuards(ListingReadGuard)
  @ApiOperation({ summary: 'Public: single listing detail' })
  findOne(@Param('id') id: string, @Req() req: ListingReadRequest) {
    return this.svc.findOne(
      id,
      req.listingReadOwner ? req.authUserId : undefined,
    );
  }

  // ─── Provider CRUD ────────────────────────────────────────────────────────

  @Post()
  @ApiBearerAuth()
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(Role.PROVIDER)
  @ApiOperation({ summary: 'LIST-01: Create listing' })
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateListingDto) {
    return this.svc.create(req.authUserId, dto);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(Role.PROVIDER)
  @ApiOperation({ summary: 'LIST-01: Update listing' })
  update(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateListingDto,
  ) {
    return this.svc.update(id, req.authUserId, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiBearerAuth()
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(Role.PROVIDER)
  @ApiOperation({ summary: 'LIST-01: Delete listing' })
  async remove(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    await this.svc.remove(id, req.authUserId);
  }

  @Post(':id/flags')
  @ApiBearerAuth()
  @UseGuards(AccessTokenGuard)
  @ApiOperation({ summary: 'ADMIN-03: Người dùng báo cáo vi phạm tin đăng' })
  flag(
    @Param('id') id: string,
    @Body() dto: FlagListingDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.svc.flag(id, req.authUserId, dto);
  }

  @Patch(':id/publish')
  @ApiBearerAuth()
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(Role.PROVIDER)
  @ApiOperation({ summary: 'LIST-01: Publish draft → ACTIVE' })
  publish(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.svc.publish(id, req.authUserId);
  }

  @Patch(':id/pause')
  @ApiBearerAuth()
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(Role.PROVIDER)
  @ApiOperation({ summary: 'LIST-06: Pause listing (ACTIVE → INACTIVE)' })
  pause(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.svc.pause(id, req.authUserId);
  }

  @Patch(':id/resume')
  @ApiBearerAuth()
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(Role.PROVIDER)
  @ApiOperation({ summary: 'LIST-06: Resume listing (INACTIVE → ACTIVE)' })
  resume(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.svc.resume(id, req.authUserId);
  }

  // ─── Image Upload ─────────────────────────────────────────────────────────

  @Post('upload-image')
  @ApiBearerAuth()
  @UseGuards(AccessTokenGuard, RolesGuard)
  // Traveler cũng gửi ảnh trả đồ ở chế độ bàn giao SELF nên không thể chỉ cho Provider
  @Roles(Role.PROVIDER, Role.TRAVELER)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload một ảnh lên Supabase, trả về URL' })
  uploadImage(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new Error('No file uploaded');
    return this.svc.uploadImage(file);
  }

  @Delete('delete-image')
  @ApiBearerAuth()
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(Role.PROVIDER)
  @ApiOperation({ summary: 'Xoá ảnh khỏi Supabase' })
  deleteImage(@Body('url') url: string) {
    return this.svc.deleteImage(url);
  }

  // ─── Bulk Upload LIST-02 ──────────────────────────────────────────────────

  @Post('bulk-upload')
  @ApiBearerAuth()
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(Role.PROVIDER)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'LIST-02: Bulk upload via CSV/Excel' })
  async bulkUpload(
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new Error('No file uploaded');
    const wb = XLSX.read(file.buffer, { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);

    const dtos: CreateListingDto[] = rows
      .filter((r) => r['title'] && r['price'] && r['location'] && r['category'] && Number(r['marketValue']) > 0)
      .map((r) => ({
        title: String(r['title']),
        description: String(r['description'] ?? r['title']),
        price: Number(r['price']),
        marketValue: Number(r['marketValue']),
        currency: String(r['currency'] ?? 'VND'),
        location: String(r['location']),
        category: String(r['category']) as any,
        amenities: r['amenities']
          ? String(r['amenities'])
              .split('|')
              .map((s) => s.trim())
          : [],
        imageUrls: r['imageUrls']
          ? String(r['imageUrls'])
              .split('|')
              .map((s) => s.trim())
          : ['https://placehold.co/800x600?text=No+Image'],
      }));

    return this.svc.bulkCreate(req.authUserId, dtos);
  }

  // ─── AI Features ─────────────────────────────────────────────────────────

  @Post('ai/suggest-category')
  @ApiBearerAuth()
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(Role.PROVIDER)
  @ApiOperation({ summary: 'LIST-03: AI auto-tag & category suggestion' })
  aiSuggest(@Body() dto: AiSuggestDto) {
    return this.svc.aiSuggestCategory(dto);
  }

  @Post('ai/generate-description')
  @ApiBearerAuth()
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(Role.PROVIDER)
  @ApiOperation({ summary: 'LIST-04: AI generate product description' })
  aiGenerate(@Body() dto: AiDescriptionDto) {
    return this.svc.aiGenerateDescription(dto);
  }

  @Post('ai/optimize-description')
  @ApiBearerAuth()
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(Role.PROVIDER)
  @ApiOperation({ summary: 'LIST-07: AI copywriting optimization' })
  aiOptimize(@Body() dto: AiOptimizeDto) {
    return this.svc.aiOptimizeDescription(dto);
  }

  @Post('ai/quality-score')
  @ApiBearerAuth()
  @UseGuards(AccessTokenGuard, RolesGuard)
  @Roles(Role.PROVIDER)
  @ApiOperation({ summary: 'LIST-05: AI listing quality score' })
  aiQuality(@Body() dto: AiQualityDto) {
    return this.svc.aiQualityScore(dto);
  }
}
