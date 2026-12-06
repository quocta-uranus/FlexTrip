import { registerDecorator, ValidationOptions } from 'class-validator';
import { matchSupportedCity } from './supported-cities';

export function IsSupportedLocation(options?: ValidationOptions) {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'isSupportedLocation',
      target: target.constructor,
      propertyName,
      options: {
        message: 'FlexTrip hiện chỉ hoạt động tại Hà Nội, Đà Nẵng và TP. Hồ Chí Minh',
        ...options,
      },
      validator: {
        validate: (value: unknown) => typeof value === 'string' && matchSupportedCity(value) !== null,
      },
    });
}
