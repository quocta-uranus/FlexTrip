import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsObject, IsOptional,
  IsString, IsUUID, Length, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ChangeDto {
  @ApiProperty({ enum: ['TRIP', 'MEMBER', 'ITEM', 'BUDGET', 'EXPENSE', 'PAYMENT'] })
  @IsIn(['TRIP', 'MEMBER', 'ITEM', 'BUDGET', 'EXPENSE', 'PAYMENT'])
  kind!: 'TRIP' | 'MEMBER' | 'ITEM' | 'BUDGET' | 'EXPENSE' | 'PAYMENT';

  @IsUUID()
  id!: string;

  @IsObject()
  data!: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  deleted?: boolean;

  /** Brings a deleted record back; without it a delete wins over an edit. */
  @IsOptional()
  @IsBoolean()
  restore?: boolean;
}

export class ChangesDto {
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ChangeDto)
  changes!: ChangeDto[];
}

export class CreateTripDto extends ChangesDto {
  @IsUUID()
  id!: string;

  /** The member who is the person uploading; becomes the leader. */
  @IsUUID()
  selfMemberId!: string;
}

export class SinceDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  since?: number;
}

export class InviteDto {
  /** With an email: an invitation only that account sees. Without: a code to share. */
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;
}

export class FindInviteDto {
  @IsOptional()
  @IsString()
  @Length(4, 20)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  inviteId?: string;
}

export class AcceptInviteDto extends FindInviteDto {
  /** Take over a name already in the trip… */
  @IsOptional()
  @IsUUID()
  memberId?: string;

  /** …or join under a new one. */
  @IsOptional()
  @IsString()
  @Length(1, 60)
  name?: string;
}
