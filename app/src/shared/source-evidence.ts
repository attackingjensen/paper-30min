export interface SourceRevisionIdentity {
  projectId: string;
  paperId: string;
  revisionId: string;
  sourceSnapshotId: string;
}

export interface SourceTaskIdentity extends SourceRevisionIdentity {
  sessionId: string;
  taskId: string;
}

interface SourceFileCoverage {
  path: string;
  fileSha256: string;
}

interface HtmlReadCoverage extends SourceFileCoverage {
  method: "html-text";
  arxivVersion: string;
  range: { unit: "utf16"; start: number; end: number; total: number };
}

interface AssetReadCoverage extends SourceFileCoverage {
  method: "asset-visual";
  arxivVersion: string;
  mime: string;
}

export interface PdfReadCoverage extends SourceFileCoverage {
  method: "pdf-page";
  pdfSnapshotId: string;
  page: number;
  pageCount: number;
  width: number;
  height: number;
  scale: number;
}

export type SourceReadCoverage = HtmlReadCoverage | AssetReadCoverage | PdfReadCoverage;

export type SourceReadEvidence = SourceTaskIdentity & {
  evidenceId: string;
  coverage: SourceReadCoverage;
  contentSha256: string;
};

export interface SourceReadReport {
  checked: string[];
  unchecked: string[];
}
