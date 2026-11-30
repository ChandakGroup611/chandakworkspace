// Design stage roadmap reference list. Kept apart from eyTenderData.ts (1.3 MB of sample data),
// so the roadmap screen does not pull the sample data into the page.
export interface DesignStageItem {
  stageName: string;
  consultant: string;
  deliverable: string;
}

export const EY_DESIGN_STAGES: DesignStageItem[] = [
  { stageName: "Stage 1: Feasibility & Roadmap", consultant: "Architectural", deliverable: "Topographical survey, statutory applicability, and site constraints analysis" },
  { stageName: "Stage 1: Feasibility & Roadmap", consultant: "Liaisoning", deliverable: "DP / Master Plan zoning validation & initial feasibility report" },
  { stageName: "Stage 2: Concept Design Freeze", consultant: "Architectural", deliverable: "Massing studies, area statements, and architectural master planning" },
  { stageName: "Stage 2: Concept Design Freeze", consultant: "Environmental", deliverable: "Environmental strategy and sustainability benchmarks" },
  { stageName: "Stage 3: Design Basis Freeze", consultant: "Geotechnical", deliverable: "Soil investigation report and foundation recommendations" },
  { stageName: "Stage 3: Design Basis Freeze", consultant: "Structural", deliverable: "Structural Design Basis Report (DBR) & preliminary sizing" },
  { stageName: "Stage 3: Design Basis Freeze", consultant: "MEPF Services", deliverable: "MEP Design Basis Report (DBR) & utility load calculations" },
  { stageName: "Stage 4: Schematic Design Freeze", consultant: "Structural", deliverable: "RCC framing schemes, column-beam layouts, and slab thicknesses" },
  { stageName: "Stage 4: Schematic Design Freeze", consultant: "MEPF Services", deliverable: "Shaft layouts, plant room locations, and lift core configurations" },
  { stageName: "Stage 4: Schematic Design Freeze", consultant: "Façade", deliverable: "Façade concept drawings, glazing types, and wind load parameters" },
  { stageName: "Stage 5: Detailed Design", consultant: "Structural", deliverable: "Detailed structural framing, PT slab designs, and foundation details" },
  { stageName: "Stage 5: Detailed Design", consultant: "MEPF Services", deliverable: "Piping schematics, duct layouts, electrical single-line diagrams (SLD)" },
  { stageName: "Stage 5: Detailed Design", consultant: "Façade", deliverable: "Façade shop drawing review & bracket connection details" },
  { stageName: "Stage 6: Tender Design & BOQ", consultant: "Quantity Surveyor", deliverable: "Detailed Bill of Quantities (BOQ) and item specifications" },
  { stageName: "Stage 6: Tender Design & BOQ", consultant: "Architectural", deliverable: "Tender drawings set and architectural finishes schedule" },
  { stageName: "Stage 6: Tender Design & BOQ", consultant: "MEPF Services", deliverable: "MEPF tender package, technical specifications, and vendor lists" },
  { stageName: "Stage 7: Pre-Construction / GFC", consultant: "Structural", deliverable: "Good For Construction (GFC) drawings issued for foundation and columns" },
  { stageName: "Stage 7: Pre-Construction / GFC", consultant: "Architectural", deliverable: "GFC masonry, door-window schedules, and core layouts" },
  { stageName: "Stage 8: Construction Support", consultant: "Structural", deliverable: "Site inspection reports, TPQA audit clearance, and bar bending schedule validation" },
  { stageName: "Stage 8: Construction Support", consultant: "MEPF Services", deliverable: "Site coordination inspections and builder's work validation" }
];
