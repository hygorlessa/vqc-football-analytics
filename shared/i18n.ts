/**
 * VQC presentation localization only.
 * Never translate canonical football terminology, stored classifications,
 * database keys, sheet names, evidence identifiers, or user-authored content.
 */
export const supportedLocales = ['en-US', 'pt-BR', 'es-MX'] as const;
export type VqcLocale = typeof supportedLocales[number];

export const localeLabels: Record<VqcLocale, string> = {
  'en-US': 'English (US)',
  'pt-BR': 'Português (Brasil)',
  'es-MX': 'Español (México)'
};

export function resolveLocale(input: unknown): VqcLocale {
  return typeof input === 'string' && supportedLocales.includes(input as VqcLocale)
    ? input as VqcLocale : 'en-US';
}

export function preferredLocale(language: string | undefined): VqcLocale {
  if (!language) return 'en-US';
  const normalized = language.toLowerCase();
  if (normalized.startsWith('pt')) return 'pt-BR';
  if (normalized.startsWith('es')) return 'es-MX';
  return 'en-US';
}

/** Source strings double as English fallback, so unknown keys never disappear. */
const pairs: Array<readonly [string, string, string]> = [
  ['Language', 'Idioma', 'Idioma'],
  ['Interface language', 'Idioma da interface', 'Idioma de la interfaz'],
  ['Change language', 'Alterar idioma', 'Cambiar idioma'],
  ['Your language preference is saved on this device.', 'Sua preferência de idioma é salva neste dispositivo.', 'Tu preferencia de idioma se guarda en este dispositivo.'],
  ['Technical football terms and canonical fields remain unchanged.', 'Os termos técnicos de futebol americano e os campos canônicos não são traduzidos.', 'Los términos técnicos de futbol americano y los campos canónicos no se traducen.'],
  ['Dashboard', 'Painel', 'Panel'],
  ['Games & Film', 'Jogos e vídeos', 'Partidos y videos'],
  ['QC Queue', 'Fila de QC', 'Cola de QC'],
  ['Advance Scout', 'Scout avançado', 'Scout avanzado'],
  ['Tactical Intelligence', 'Inteligência tática', 'Inteligencia táctica'],
  ['Benchmark Center', 'Central de benchmark', 'Centro de benchmark'],
  ['Cost & Token Intelligence', 'Custos e tokens', 'Costos y tokens'],
  ['Tendency Engine', 'Motor de tendências', 'Motor de tendencias'],
  ['Vulnerabilities', 'Vulnerabilidades', 'Vulnerabilidades'],
  ['Game Plan Board', 'Quadro de Game Plan', 'Tablero de Game Plan'],
  ['Player Profiles', 'Perfis de jogadores', 'Perfiles de jugadores'],
  ['Special Teams', 'Special Teams', 'Special Teams'],
  ['Opponents', 'Adversários', 'Rivales'],
  ['Exports (V4 / V5)', 'Exportações (V4 / V5)', 'Exportaciones (V4 / V5)'],
  ['Config & Rules', 'Configurações e regras', 'Configuración y reglas'],
  ['Main navigation', 'Navegação principal', 'Navegación principal'],
  ['All sections', 'Todas as seções', 'Todas las secciones'],
  ['Open all sections', 'Abrir todas as seções', 'Abrir todas las secciones'],
  ['Close menu', 'Fechar menu', 'Cerrar menú'],
  ['More', 'Mais', 'Más'],
  ['VQC navigation', 'Navegação VQC', 'Navegación VQC'],
  ['Mobile quick navigation', 'Navegação rápida móvel', 'Navegación rápida móvil'],
  ['Sign out', 'Sair', 'Cerrar sesión'],
  ['Service status not verified', 'Status dos serviços não verificado', 'Estado de los servicios sin verificar'],
  ['Firestore and Vertex require a session, permissions and environment validation.', 'Firestore e Vertex exigem sessão, permissões e validação do ambiente.', 'Firestore y Vertex requieren sesión, permisos y validación del entorno.'],
  ['Load reference data', 'Carregar dados de referência', 'Cargar datos de referencia'],
  ['Load demo data in this workspace? This may modify reference records for this user.', 'Carregar dados de demonstração neste workspace? Isso pode alterar os registros de referência deste usuário.', '¿Cargar datos de demostración en este espacio de trabajo? Esto puede modificar registros de referencia de este usuario.'],
  ['Verifying Firebase Authentication session...', 'Verificando sessão de autenticação do Firebase...', 'Verificando la sesión de autenticación de Firebase...'],
  ['Demo reference film dataset loaded into your Firestore workspace!', 'Dataset demonstrativo carregado no seu workspace do Firestore!', '¡Conjunto de videos de demostración cargado en tu espacio de Firestore!'],
  ['VQC Command Center', 'Central de comando VQC', 'Centro de mando VQC'],
  ['College & Pro Film System', 'Sistema de vídeo universitário e profissional', 'Sistema de video universitario y profesional'],
  ['Evidence-First Analytics • Identifiable Denominators • Zero Fake Precision', 'Análise baseada em evidências • Denominadores identificáveis • Sem falsa precisão', 'Análisis basado en evidencia • Denominadores identificables • Sin falsa precisión'],
  ['Open Game Plan Board', 'Abrir quadro de Game Plan', 'Abrir tablero de Game Plan'],
  ['Loading VQC Intelligence Center...', 'Carregando central de inteligência VQC...', 'Cargando centro de inteligencia VQC...'],
  ['TOTAL SNAPS', 'TOTAL DE SNAPS', 'TOTAL DE SNAPS'],
  ['STRONG TENDENCIES', 'TENDÊNCIAS FORTES', 'TENDENCIAS FUERTES'],
  ['PRIMARY TARGETS (VPS 17-20)', 'ALVOS PRIORITÁRIOS (VPS 17–20)', 'OBJETIVOS PRIORITARIOS (VPS 17–20)'],
  ['PENDING QC REVIEW', 'REVISÕES DE QC PENDENTES', 'REVISIONES DE QC PENDIENTES'],
  ['Data Quality & Evidence Discipline Dashboard', 'Painel de qualidade dos dados e evidências', 'Panel de calidad de datos y evidencia'],
  ['COVERAGE IDENTIFIABLE:', 'COVERAGE IDENTIFICÁVEL:', 'COVERAGE IDENTIFICABLE:'],
  ['FRONT IDENTIFIABLE:', 'FRONT IDENTIFICÁVEL:', 'FRONT IDENTIFICABLE:'],
  ['ANALYTICS WEIGHT LOGIC:', 'PESOS DE ANÁLISE:', 'PESOS DEL ANÁLISIS:'],
  ['DISPROVE CRITERIA:', 'CRITÉRIOS DE REFUTAÇÃO:', 'CRITERIOS DE REFUTACIÓN:'],
  ['High-Lift Tendencies', 'Tendências com alto lift', 'Tendencias con alto lift'],
  ['All Tendencies', 'Todas as tendências', 'Todas las tendencias'],
  ['Score:', 'Pontuação:', 'Puntuación:'],
  ['Baseline:', 'Linha de base:', 'Línea base:'],
  ['Attack:', 'Ataque:', 'Ataque:'],
  ['Only identifiable reps used in coverage denominators!', 'Somente reps identificáveis entram no denominador de coverage!', 'Solo las reps identificables cuentan en el denominador de coverage.'],
  ['Endzone clips confirm fronts even when DBs are off-screen.', 'Vídeos endzone podem confirmar fronts mesmo sem DBs visíveis.', 'Los videos endzone pueden confirmar fronts aun cuando los DBs no aparecen.'],
  ['Limited snaps receive 0.5 weight; Excluded receive 0.', 'Snaps limitados recebem peso 0,5; excluídos recebem 0.', 'Los snaps limitados tienen peso 0.5; excluidos, 0.'],
  ['Disprove audit required before full weight', 'A auditoria de refutação é necessária para peso integral', 'Se requiere auditoría de refutación antes del peso completo'],
  ['Scout Data & Workbook Exports (Section 83-90)', 'Dados de scout e exportação de planilhas (seções 83–90)', 'Datos de scout y exportación de hojas (secciones 83–90)'],
  ['Full multi-sheet Excel workbooks, raw JSON database backups, and printable game-plan sheets.', 'Planilhas Excel completas, backup JSON bruto e folhas de Game Plan para impressão.', 'Libros Excel completos, respaldos JSON sin modificar y hojas de Game Plan para imprimir.'],
  ['VQC v5 Automated Workbook (.xlsx)', 'Planilha automatizada VQC v5 (.xlsx)', 'Libro automatizado VQC v5 (.xlsx)'],
  ['VQC v4 Universal Scout Schema (.xlsx)', 'Esquema universal de scout VQC v4 (.xlsx)', 'Esquema universal de scout VQC v4 (.xlsx)'],
  ['17 Canonical Sheets (Section 86)', '17 abas canônicas (seção 86)', '17 hojas canónicas (sección 86)'],
  ['12 Base Sheets (Section 83)', '12 abas básicas (seção 83)', '12 hojas base (sección 83)'],
  ['Recommended', 'Recomendado', 'Recomendado'],
  ['Generating Workbook...', 'Gerando planilha...', 'Generando libro...'],
  ['Download V5 Workbook (.xlsx)', 'Baixar planilha V5 (.xlsx)', 'Descargar libro V5 (.xlsx)'],
  ['Download V4 Workbook (.xlsx)', 'Baixar planilha V4 (.xlsx)', 'Descargar libro V4 (.xlsx)'],
  ['Full Database JSON Backup', 'Backup JSON completo do banco de dados', 'Respaldo JSON completo de la base de datos'],
  ['Complete Structured System Backup', 'Backup estruturado completo do sistema', 'Respaldo estructurado completo del sistema'],
  ['Download JSON Snapshot', 'Baixar cópia JSON', 'Descargar copia JSON'],
  ['Coaching Staff Print Sheet', 'Folha para comissão técnica', 'Hoja para cuerpo técnico'],
  ['Laminated Call Sheet Format', 'Formato de Call Sheet para plastificação', 'Formato Call Sheet para plastificar'],
  ['Print Call Sheets', 'Imprimir Call Sheets', 'Imprimir Call Sheets'],
  ['✓ Verified conditional rate & lift calculations', '✓ Cálculos verificados de taxa condicional e lift', '✓ Cálculos verificados de tasa condicional y lift'],
  ['✓ VPS (Vulnerability Priority Score) matrix', '✓ Matriz VPS (Vulnerability Priority Score)', '✓ Matriz VPS (Vulnerability Priority Score)'],
  ['✓ Traceable data lineage for every play call', '✓ Linhagem de dados rastreável para cada play call', '✓ Trazabilidad de datos para cada play call'],
  ['✓ Standard Excel pivot table ready', '✓ Pronto para tabelas dinâmicas do Excel', '✓ Listo para tablas dinámicas de Excel'],
  ['✓ Complete vocabulary enum dictionary', '✓ Dicionário completo de enums', '✓ Diccionario completo de enums'],
  ['✓ Raw observation facts with timestamps', '✓ Observações brutas com timestamps', '✓ Observaciones sin procesar con timestamps'],
  ['Loading System Engine Configuration...', 'Carregando configurações do motor...', 'Cargando configuración del motor...'],
  ['VQC Engine Configuration & Rule Library', 'Configuração do motor VQC e biblioteca de regras', 'Configuración del motor VQC y biblioteca de reglas'],
  ['Save Configuration', 'Salvar configuração', 'Guardar configuración'],
  ['Select Football Concept Rule:', 'Selecione uma regra de futebol americano:', 'Selecciona una regla de futbol americano:'],
  ['Coach Sign In', 'Entrar como coach', 'Iniciar sesión como coach'],
  ['Register Staff Account', 'Cadastrar comissão técnica', 'Registrar cuerpo técnico'],
  ['Coach Name / Role:', 'Nome / função do coach:', 'Nombre / función del coach:'],
  ['Staff Email:', 'E-mail da comissão técnica:', 'Correo del cuerpo técnico:'],
  ['Password:', 'Senha:', 'Contraseña:'],
  ['Authenticating...', 'Autenticando...', 'Autenticando...'],
  ['Enter VQC Command Center', 'Entrar na central VQC', 'Entrar al centro VQC'],
  ['Create Coaching Account', 'Criar conta de coach', 'Crear cuenta de coach'],
  ['Firebase Authentication Not Configured', 'Autenticação Firebase não configurada', 'Autenticación de Firebase sin configurar'],
  ['Missing Environment Variables:', 'Variáveis de ambiente ausentes:', 'Variables de entorno faltantes:'],
  ['Configure these variables in .env and restart the server.', 'Configure essas variáveis no .env e reinicie o servidor.', 'Configura estas variables en .env y reinicia el servidor.'],
  // Excel human-readable metadata. Canonical sheets, technical enum codes and field keys stay immutable.
  ['Total Snaps', 'Total de snaps', 'Total de snaps'],
  ['Audited Snaps (All Terminal Outcomes)', 'Snaps auditados (todos os desfechos finais)', 'Snaps auditados (todos los resultados finales)'],
  ['AI Evidence-Verified Snaps', 'Snaps verificados por evidências de IA', 'Snaps verificados con evidencia de IA'],
  ['Terminal QC Snaps', 'Snaps com QC finalizado', 'Snaps con QC finalizado'],
  ['Coach Manual Overrides', 'Correções manuais dos coaches', 'Correcciones manuales de coaches'],
  ['Legacy Unverified Snaps', 'Snaps legados não verificados', 'Snaps heredados sin verificar'],
  ['Full-Weight Validated Snaps (VALIDATED / RECLASSIFIED)', 'Snaps validados com peso integral (VALIDATED / RECLASSIFIED)', 'Snaps validados con peso completo (VALIDATED / RECLASSIFIED)'],
  ['Limited Snaps (0.5 Weight)', 'Snaps limitados (peso 0,5)', 'Snaps limitados (peso 0.5)'],
  ['Contested Snaps (0.0 Weight)', 'Snaps contestados (peso 0)', 'Snaps cuestionados (peso 0)'],
  ['Excluded Snaps', 'Snaps excluídos', 'Snaps excluidos'],
  ['Pending QC Snaps', 'Snaps com QC pendente', 'Snaps con QC pendiente'],
  ['Failed Snaps', 'Snaps com falha', 'Snaps con error'],
  ['Strong Tendencies', 'Tendências fortes', 'Tendencias fuertes'],
  ['Actionable Tendencies', 'Tendências acionáveis', 'Tendencias accionables'],
  ['Primary Game Plan Targets (VPS 17-20)', 'Alvos prioritários do Game Plan (VPS 17–20)', 'Objetivos prioritarios del Game Plan (VPS 17–20)'],
  ['Provisional VPS Candidates', 'Candidatos provisórios a VPS', 'Candidatos provisionales a VPS'],
  ['Film Angle', 'Ângulo de filmagem', 'Ángulo de grabación'],
  ['Full field view showing 22 players', 'Visão do campo com 22 jogadores', 'Vista del campo con 22 jugadores'],
  ['High endzone angle focused on line of scrimmage', 'Visão endzone elevada voltada à line of scrimmage', 'Vista endzone elevada enfocada en la line of scrimmage'],
  ['Television broadcast copy with pan/zoom', 'Filmagem de transmissão com pan/zoom', 'Video de transmisión con paneo/zoom'],
  ['100% visible, unambiguous proof', 'Prova totalmente visível e inequívoca', 'Prueba totalmente visible e inequívoca'],
  ['Clear evidence with standard keys', 'Evidência clara com indicadores confiáveis', 'Evidencia clara con indicadores confiables'],
  ['Plausible interpretation, minor limitation', 'Interpretação plausível com pequena limitação', 'Interpretación plausible con limitación menor'],
  ['Severe camera angle or obstructed view', 'Ângulo de câmera limitante ou visão obstruída', 'Ángulo de cámara limitado o vista obstruida'],
  ['Insufficient evidence to classify', 'Evidência insuficiente para classificar', 'Evidencia insuficiente para clasificar'],
  ['VQC Universal Scout System - Version 4.0 Export', 'Sistema universal de scout VQC — exportação 4.0', 'Sistema universal de scout VQC — exportación 4.0'],
  ['Strict Evidence Discipline Architecture', 'Arquitetura rigorosa de evidências', 'Arquitectura rigurosa de evidencia'],
  ['Evidence Hierarchy', 'Hierarquia de evidências', 'Jerarquía de evidencia'],
  ['Identifiable Denominators', 'Denominadores identificáveis', 'Denominadores identificables'],
  ['UNKNOWN calls are never counted against coverage denominators.', 'Classificações UNKNOWN não entram nos denominadores de coverage.', 'Clasificaciones UNKNOWN no cuentan en los denominadores de coverage.'],
  ['Quality Control', 'Controle de qualidade', 'Control de calidad'],
  ['Every conclusion includes confidence score and traceable observations.', 'Toda conclusão inclui confiança e observações rastreáveis.', 'Cada conclusión incluye confianza y observaciones rastreables.'],
  ['Unique snap key (e.g. GT-S001)', 'Identificador único de snap (ex.: GT-S001)', 'Identificador único de snap (ej.: GT-S001)'],
  ['Canonical coverage call', 'Classificação canônica de coverage', 'Clasificación canónica de coverage'],
  ['Minimum sample to evaluate pattern', 'Amostra mínima para avaliar padrão', 'Muestra mínima para evaluar patrón'],
  ['Sample required for Strong Tendency', 'Amostra exigida para Strong Tendency', 'Muestra requerida para Strong Tendency'],
  ['Minimum rate for Candidate', 'Taxa mínima para Candidate', 'Tasa mínima para Candidate'],
  ['Minimum rate for Strong', 'Taxa mínima para Strong', 'Tasa mínima para Strong'],
  ['Minimum lift for Candidate', 'Lift mínimo para Candidate', 'Lift mínimo para Candidate'],
  ['Minimum lift for Strong', 'Lift mínimo para Strong', 'Lift mínimo para Strong'],
  ['Top patterns displayed on Game Plan', 'Principais padrões exibidos no Game Plan', 'Principales patrones mostrados en Game Plan'],
  ['Conditional Rate / Baseline Rate', 'Taxa condicional / taxa de base', 'Tasa condicional / tasa base'],
  ['Independent 15-dimension confidence', 'Confiança independente nas 15 dimensões', 'Confianza independiente en 15 dimensiones'],
  ['Fully automated conditional rate, lift, and VPS engine', 'Motor automatizado de taxa condicional, lift e VPS', 'Motor automatizado de tasa condicional, lift y VPS'],
  ['VQC Automated Tendency & Game Plan Engine - V5.0', 'Motor VQC de tendências e Game Plan — V5.0', 'Motor VQC de tendencias y Game Plan — V5.0'],
  ['Frequency (1-5) + Confidence (1-5) + Inducibility (1-5) + Exploitability (1-5) = 20 max', 'Frequência (1–5) + confiança (1–5) + indução (1–5) + exploração (1–5) = máximo 20', 'Frecuencia (1–5) + confianza (1–5) + inducibilidad (1–5) + explotación (1–5) = máximo 20']
];

const translations = {
  'pt-BR': new Map(pairs.map(([key, pt]) => [key, pt])),
  'es-MX': new Map(pairs.map(([key, , es]) => [key, es]))
};

export function translate(locale: VqcLocale, source: string): string {
  return locale === 'en-US' ? source : (translations[locale].get(source) ?? source);
}
