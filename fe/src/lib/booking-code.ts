// Một đơn chỉ hiển thị bằng một mã duy nhất ở mọi màn hình, hợp đồng và hoá đơn.
export function bookingCode(id: string): string {
  return `#${id.slice(-12).toUpperCase()}`;
}

// Tranh chấp và giao dịch cũng dùng mã ngắn dễ đọc, cùng kiểu với mã đơn, thay cho chuỗi ID dài của hệ thống.
export function disputeCode(id: string): string {
  return `#TC-${id.slice(-8).toUpperCase()}`;
}

export function paymentCode(id: string): string {
  return `GD-${id.slice(-8).toUpperCase()}`;
}
