"use client";

import React, { useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { downloadWorkbook, type SheetSpec } from "./excel";

export function ExportWorkbookButton({
  fileName,
  sheets,
  label = "Export to Excel",
  disabled = false,
}: {
  fileName: string;
  sheets: SheetSpec[];
  label?: string;
  disabled?: boolean;
}) {
  const [exporting, setExporting] = useState(false);

  async function handleClick() {
    setExporting(true);
    try {
      await downloadWorkbook(fileName, sheets);
    } finally {
      setExporting(false);
    }
  }

  return (
    <AppButton
      type="button"
      size="sm"
      variant="outline"
      isLoading={exporting}
      disabled={disabled}
      onClick={handleClick}
      leftIcon={<FileSpreadsheet className="h-3.5 w-3.5" />}
    >
      {label}
    </AppButton>
  );
}
