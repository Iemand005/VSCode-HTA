/// <reference types="activex-interop" />
/// <reference types="activex-iwshruntimelibrary" />
/// <reference types="activex-scripting" />
/// <reference types="activex-shell" />

type RegValue = string | number | SafeArray<string> | SafeArray<number>;

interface HTMLApplicationElement {
    readonly applicationName: string;
    readonly border: string;
    readonly borderStyle: string;
    readonly caption: boolean;
    readonly commandLine: string;
    readonly contextMenu: string;
    readonly icon: string;
    readonly innerBorder: string;
    readonly maximizeButton: boolean;
    readonly minimizeButton: boolean;
    readonly navigable: string;
    readonly scroll: string;
    readonly scrollFlat: string;
    readonly selection: string;
    readonly showInTaskBar: boolean;
    readonly singleInstance: boolean;
    readonly sysMenu: boolean;
    readonly version: string;
    readonly windowState: string;
}