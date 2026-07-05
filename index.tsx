/*
 * Vencord userplugin: TicketTemplates
 * Fügt einen Button in die Chatleiste ein, über den du vordefinierte
 * Support-Antworten auswählen und einfügen kannst.
 *
 * Installation:
 *   1. Ordner nach  Vencord/src/userplugins/ticketTemplates/  kopieren
 *   2. im Vencord-Ordner:  pnpm build
 *   3. Discord neu starten -> Plugin in den Einstellungen aktivieren
 */

import { ChatBarButton, ChatBarButtonFactory } from "@api/ChatButtons";
import { definePluginSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { insertTextIntoChatInputBox } from "@utils/discord";
import definePlugin, { OptionType } from "@utils/types";
import { RenderModalProps } from "@vencord/discord-types";
import { ContextMenuApi, Menu, Modal, openModal, React, TextInput, UserStore, useState } from "@webpack/common";

// ---------------------------------------------------------------------------
// Typen & Standard-Vorlagen
// ---------------------------------------------------------------------------

interface Template {
    name: string;
    content: string;
}

// Diese Vorlagen kannst du in den Plugin-Einstellungen komplett anpassen.
const DEFAULT_TEMPLATES: Template[] = [
    {
        name: "Freitext",
        content:
            "Hallo <@{USER}> und willkommen im Ticket Support,\n\n" +
            "{TEXT}\n\n" +
            "Grüße,\n<@{ME}>\n-# Support"
    }
];

// ---------------------------------------------------------------------------
// Platzhalter-Logik
// ---------------------------------------------------------------------------

// Findet Platzhalter der Form {NAME}
function getPlaceholders(content: string): string[] {
    const re = /\{([A-Za-z0-9_]+)\}/g;
    const set = new Set<string>();
    let m: RegExpExecArray | null;
    while ((m = re.exec(content)) !== null) set.add(m[1]);
    return [...set];
}

function applyTemplate(content: string, values: Record<string, string>): string {
    return content.replace(/\{([A-Za-z0-9_]+)\}/g, (_, key) => values[key] ?? "");
}

// ---------------------------------------------------------------------------
// Einstellungen (Vorlagen als JSON bearbeitbar)
// ---------------------------------------------------------------------------

const settings = definePluginSettings({
    templatesJson: {
        type: OptionType.STRING,
        description: "Vorlagen (JSON)",
        default: JSON.stringify(DEFAULT_TEMPLATES, null, 2),
        hidden: true
    },
    editor: {
        type: OptionType.COMPONENT,
        description: "Vorlagen bearbeiten",
        component: () => <TemplatesEditor />
    }
});

function getTemplates(): Template[] {
    try {
        const parsed = JSON.parse(settings.store.templatesJson);
        if (Array.isArray(parsed)) {
            return parsed.filter(t => t && typeof t.name === "string" && typeof t.content === "string");
        }
    } catch {
        // Ungültiges JSON -> Fallback
    }
    return DEFAULT_TEMPLATES;
}

const textareaStyle: React.CSSProperties = {
    width: "100%",
    minHeight: "120px",
    resize: "vertical",
    fontFamily: "var(--font-primary)",
    fontSize: "14px",
    padding: "8px",
    borderRadius: "6px",
    background: "var(--input-background)",
    color: "var(--text-normal)",
    border: "1px solid var(--input-border, transparent)"
};

function TemplatesEditor() {
    const [templates, setTemplates] = useState<Template[]>(getTemplates);

    const save = (next: Template[]) => {
        setTemplates(next);
        settings.store.templatesJson = JSON.stringify(next, null, 2);
    };

    const update = (index: number, patch: Partial<Template>) =>
        save(templates.map((t, i) => i === index ? { ...t, ...patch } : t));

    const remove = (index: number) =>
        save(templates.filter((_, i) => i !== index));

    const add = () =>
        save([...templates, { name: "Neue Vorlage", content: "" }]);

    return (
        <section>
            <Heading>Vorlagen</Heading>

            {templates.length === 0 && (
                <Paragraph style={{ marginBottom: "8px" }}>
                    Noch keine Vorlagen – füge unten eine hinzu.
                </Paragraph>
            )}

            {templates.map((tpl, i) => (
                <div
                    key={i}
                    style={{
                        background: "var(--background-secondary)",
                        borderRadius: "8px",
                        padding: "12px",
                        marginBottom: "12px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px"
                    }}
                >
                    <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                        <div style={{ flex: 1 }}>
                            <TextInput
                                value={tpl.name}
                                placeholder="Name der Vorlage"
                                onChange={(v: string) => update(i, { name: v })}
                            />
                        </div>
                        <Button
                            size="small"
                            variant="dangerPrimary"
                            onClick={() => remove(i)}
                        >
                            Entfernen
                        </Button>
                    </div>
                    <textarea
                        spellCheck={false}
                        style={textareaStyle}
                        value={tpl.content}
                        placeholder={"Text der Vorlage, z. B.:\nHallo <@{USER}>,\n{TEXT}"}
                        onChange={e => update(i, { content: e.currentTarget.value })}
                    />
                </div>
            ))}

            <Button size="small" onClick={add}>
                Vorlage hinzufügen
            </Button>

            <Paragraph style={{ marginTop: "12px" }}>
                Platzhalter: {"{USER}"} = User-ID des Ticket-Erstellers (wird als Erwähnung gesendet),{" "}
                {"{TEXT}"} = Freitext (mehrzeilig), {"{ME}"} = deine eigene User-ID (wird automatisch
                eingesetzt). Eigene Platzhalter wie {"{GRUND}"} sind ebenfalls erlaubt – für jeden
                Platzhalter erscheint beim Einfügen ein Eingabefeld.
            </Paragraph>
        </section>
    );
}

// ---------------------------------------------------------------------------
// Modal zum Ausfüllen von Platzhaltern
// ---------------------------------------------------------------------------

function FillModal({ modalProps, template, placeholders, autoValues }: {
    modalProps: RenderModalProps;
    template: Template;
    placeholders: string[];
    autoValues: Record<string, string>;
}) {
    const [values, setValues] = useState<Record<string, string>>({});

    const insert = () => {
        insertTextIntoChatInputBox(applyTemplate(template.content, { ...autoValues, ...values }));
        modalProps.onClose();
    };

    return (
        <Modal
            {...modalProps}
            size="md"
            title={template.name}
            actions={[
                { text: "Einfügen", variant: "primary", onClick: insert },
                { text: "Abbrechen", variant: "secondary", onClick: modalProps.onClose }
            ]}
        >
            {placeholders.map(p => (
                <div key={p} style={{ marginBottom: "12px" }}>
                    <Heading>{p}</Heading>
                    {p === "TEXT" ? (
                        <textarea
                            spellCheck={false}
                            style={textareaStyle}
                            value={values[p] ?? ""}
                            placeholder="Freitext …"
                            onChange={e => {
                                const v = e.currentTarget.value;
                                setValues(prev => ({ ...prev, [p]: v }));
                            }}
                        />
                    ) : (
                        <TextInput
                            value={values[p] ?? ""}
                            placeholder={p === "USER" ? "User-ID des Ticket-Erstellers" : ""}
                            onChange={(v: string) => setValues(prev => ({ ...prev, [p]: v }))}
                        />
                    )}
                </div>
            ))}
        </Modal>
    );
}

function runTemplate(template: Template) {
    // Platzhalter, die automatisch gefüllt werden und daher nicht abgefragt werden
    const autoValues: Record<string, string> = {
        ME: UserStore.getCurrentUser()?.id ?? ""
    };

    const placeholders = getPlaceholders(template.content).filter(p => !(p in autoValues));
    if (placeholders.length === 0) {
        insertTextIntoChatInputBox(applyTemplate(template.content, autoValues));
        return;
    }
    openModal(modalProps => (
        <FillModal modalProps={modalProps} template={template} placeholders={placeholders} autoValues={autoValues} />
    ));
}

// ---------------------------------------------------------------------------
// Auswahl-Menü + Chatleisten-Button
// ---------------------------------------------------------------------------

function TemplateMenu() {
    const templates = getTemplates();
    return (
        <Menu.Menu
            navId="ticket-templates"
            onClose={ContextMenuApi.closeContextMenu}
            aria-label="Support-Vorlagen"
        >
            {templates.length === 0 && (
                <Menu.MenuItem id="tt-empty" label="Keine Vorlagen konfiguriert" disabled />
            )}
            {templates.map((tpl, i) => (
                <Menu.MenuItem
                    key={i}
                    id={"tt-" + i}
                    label={tpl.name}
                    action={() => runTemplate(tpl)}
                />
            ))}
        </Menu.Menu>
    );
}

function TemplateIcon() {
    return (
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path
                fill="currentColor"
                d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Zm4 18H6V4h7v5h5v11ZM8 12h8v2H8v-2Zm0 4h6v2H8v-2Z"
            />
        </svg>
    );
}

const TemplateButton: ChatBarButtonFactory = ({ isAnyChat }) => {
    if (!isAnyChat) return null;

    return (
        <ChatBarButton
            tooltip="Support-Vorlagen"
            onClick={(e: React.MouseEvent) => {
                ContextMenuApi.openContextMenu(e, () => <TemplateMenu />);
            }}
        >
            <TemplateIcon />
        </ChatBarButton>
    );
};

// ---------------------------------------------------------------------------
// Plugin-Definition
// ---------------------------------------------------------------------------

export default definePlugin({
    name: "TicketTemplates",
    description: "Fügt vordefinierte Support-Antworten über ein Menü in der Chatleiste ein.",
    authors: [{ name: "You", id: 0n }],
    settings,

    chatBarButton: {
        icon: TemplateIcon,
        render: TemplateButton
    }
});
