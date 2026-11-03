/**
 * VQC v6.2 — Structured Domain & Infrastructure Error Hierarchy
 * Ensures every failure mode carries a machine-readable errorCode, stage, retryability, and HTTP status.
 */

export interface VQCErrorDetails {
  errorCode: string;
  failedStage?: string;
  retryable: boolean;
  httpStatus: number;
  context?: Record<string, unknown>;
}

export class VQCBaseError extends Error {
  public readonly errorCode: string;
  public readonly failedStage?: string;
  public readonly retryable: boolean;
  public readonly httpStatus: number;
  public readonly failedAt: string;
  public readonly context?: Record<string, unknown>;

  constructor(message: string, details: VQCErrorDetails) {
    super(message);
    this.name = new.target.name;
    this.errorCode = details.errorCode;
    this.failedStage = details.failedStage;
    this.retryable = details.retryable;
    this.httpStatus = details.httpStatus;
    this.failedAt = new Date().toISOString();
    this.context = details.context;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  public toJSON() {
    return {
      name: this.name,
      errorCode: this.errorCode,
      errorMessage: this.message,
      failedStage: this.failedStage,
      retryable: this.retryable,
      failedAt: this.failedAt,
      context: this.context
    };
  }
}

export class StorageNotConfiguredError extends VQCBaseError {
  constructor(message: string, context?: Record<string, unknown>) {
    super(message, {
      errorCode: 'STORAGE_NOT_CONFIGURED',
      failedStage: 'STORAGE_INIT',
      retryable: false,
      httpStatus: 503,
      context
    });
  }
}

export class UploadSessionError extends VQCBaseError {
  constructor(message: string, retryable = true, context?: Record<string, unknown>) {
    super(message, {
      errorCode: 'UPLOAD_SESSION_ERROR',
      failedStage: 'UPLOAD_SESSION',
      retryable,
      httpStatus: 502,
      context
    });
  }
}

export type MediaFailedStage =
  | 'GCS_FINALIZE'
  | 'SIZE_ENVELOPE_CHECK'
  | 'SOURCE_DOWNLOAD'
  | 'FFPROBE_METADATA'
  | 'SNAP_SUBCLIP_ENCODE'
  | 'FRAME_EXTRACTION'
  | 'ARTIFACT_UPLOAD';

export class MediaProcessingError extends VQCBaseError {
  constructor(
    message: string,
    failedStage: MediaFailedStage = 'SNAP_SUBCLIP_ENCODE',
    retryable = true,
    errorCode = 'MEDIA_PROCESSING_FAILED',
    httpStatus = 422,
    context?: Record<string, unknown>
  ) {
    super(message, {
      errorCode,
      failedStage,
      retryable,
      httpStatus,
      context
    });
  }
}

export class FrameExtractionError extends MediaProcessingError {
  constructor(message: string, retryable = true, context?: Record<string, unknown>) {
    super(message, 'FRAME_EXTRACTION', retryable, 'FRAME_EXTRACTION_FAILED', 422, context);
  }
}

export class VertexAIError extends VQCBaseError {
  constructor(message: string, retryable = true, context?: Record<string, unknown>) {
    super(message, {
      errorCode: 'VERTEX_AI_ERROR',
      failedStage: 'VERTEX_AI_INFERENCE',
      retryable,
      httpStatus: 502,
      context
    });
  }
}

/** Distinguish exhausted Vertex model capacity from internal application errors.
 * The retry is always manual; no inferred reset time or automatic paid fallback.
 */
export class VertexQuotaExhaustedError extends VQCBaseError {
  constructor(modelName: string, agent: string, snapId: string) {
    super('Limite temporário de capacidade do Vertex AI. Aguarde a disponibilidade de quota antes de retomar manualmente a auditoria.',{
      errorCode:'VERTEX_QUOTA_EXHAUSTED',
      failedStage:agent,
      retryable:true,
      httpStatus:429,
      context:{modelName,agent,snapId}
    });
  }
}

export class StructuredOutputError extends VQCBaseError {
  constructor(message: string, context?: Record<string, unknown>) {
    super(message, {
      errorCode: 'STRUCTURED_OUTPUT_INVALID',
      failedStage: 'SCHEMA_VALIDATION',
      retryable: true,
      httpStatus: 422,
      context
    });
  }
}

export class SemanticValidationError extends VQCBaseError {
  constructor(message: string, context?: Record<string, unknown>) {
    super(message, {
      errorCode: 'SEMANTIC_VALIDATION_ERROR',
      failedStage: 'SEMANTIC_VALIDATION',
      retryable: false,
      httpStatus: 422,
      context
    });
  }
}

export class AuthorizationError extends VQCBaseError {
  constructor(message = 'Authentication required or token invalid.', context?: Record<string, unknown>) {
    super(message, {
      errorCode: 'UNAUTHORIZED',
      failedStage: 'AUTH_VERIFICATION',
      retryable: false,
      httpStatus: 401,
      context
    });
  }
}

export class TenantIsolationError extends VQCBaseError {
  constructor(message = 'Access denied: resource belongs to another tenant/owner.', context?: Record<string, unknown>) {
    super(message, {
      errorCode: 'TENANT_ISOLATION_VIOLATION',
      failedStage: 'TENANT_AUTHORIZATION',
      retryable: false,
      httpStatus: 403,
      context
    });
  }
}
