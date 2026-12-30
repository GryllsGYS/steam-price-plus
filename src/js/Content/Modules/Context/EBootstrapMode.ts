// Kept outside bootstrap.ts so that Context can be used without running bootstrap.ts itself.
export const enum EBootstrapMode {
    Legacy,
    LegacyHeadless,
    React
}
