"use client";

import React from "react";
import { ThemePicker } from "@/components/theme/ThemePicker";
import { AppCard } from "@/components/ui/AppCard";
import { AppBadge } from "@/components/ui/AppBadge";
import { Sliders } from "lucide-react";
import CustomFieldsConfigurator from "@/components/settings/CustomFieldsConfigurator";
import { usePermissions } from "@/hooks/usePermissions";

export default function SettingsGallery() {
  const { hasPermission, roleCode } = usePermissions();
  const canManageCustomFields =
    roleCode === "SUPER_ADMIN" ||
    hasPermission("SETTINGS_MANAGE") ||
    hasPermission("SETTINGS_CUSTOM_FIELDS");

  return (
    <div className="space-y-8 pb-12">
      {/* Theme, Mode, Accent, Density, Typography, Live Preview & Save Bar */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-accent" />
            <h2 className="text-sm font-semibold text-muted">
              1. Theme & appearance
            </h2>
          </div>
          <AppBadge variant="info">WCAG-AA compliant</AppBadge>
        </div>

        <AppCard className="p-6">
          <ThemePicker />
        </AppCard>
      </section>

      {/* End-to-End Dynamic Custom Fields Dictionaries Map (Admin only) */}
      {canManageCustomFields && (
        <section className="space-y-4 pt-4">
          <CustomFieldsConfigurator />
        </section>
      )}
    </div>
  );
}

