"use client";

import { AdminSidebar } from "@/components/admin/AdminSidebar";
import { AdminGuard } from "@/components/admin/admin-guard";
import { NotificationBell } from "@/components/notification-bell";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#f8fafc]">
      <AdminSidebar />
      <main className="min-h-screen transition-all duration-300 lg:ml-64">
        <AdminGuard>
          {/* Thông báo của Admin (tranh chấp sắp quá hạn, đơn cần gán nhân viên...) cần một chỗ để xem. */}
          <div className="sticky top-0 z-30 flex h-14 items-center justify-end border-b bg-white/90 pl-16 pr-14 backdrop-blur lg:pl-6" style={{ borderColor: "#DCEFFB" }}>
            <NotificationBell isProvider={false} />
          </div>
          {children}
        </AdminGuard>
      </main>
    </div>
  );
}
