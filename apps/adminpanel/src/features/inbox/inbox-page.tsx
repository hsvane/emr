/**
 * Inbox (spec §13.5-13.6): three-pane layout with conversation list (filterable by channel,
 * status, assignee, search), conversation detail with message history, contact side panel,
 * message composer (respecting window state), assign/close/reopen/merge actions.
 *
 * Content translation (spec §15.4): message bodies and contact notes render through
 * `<TranslatableText>` in the viewer's locale, search results say when they matched a translation
 * only, and the composer can translate the agent's reply into the contact's locale with a preview
 * before sending (the agent's own text is kept as the reviewed translation of the sent message).
 */
import {
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { Loader2, MessageCircle, Paperclip, Send, User } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useConfirm } from '@/components/confirm-dialog';
import { ErrorAlert, PageHeader } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Textarea } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/session';
import { channelTemplatesQuery } from '@/features/channels/api';
import { filesApi, uploadFile } from '@/features/files/api';
import { useTenantEvents } from '@/features/jobs/use-tenant-events';
import { baseLanguage } from '@/features/translations/display';
import { TranslatableText } from '@/features/translations/translatable-text';
import { usersQuery } from '@/features/users/api';

import {
  conversationQuery,
  conversationsQuery,
  inboxApi,
  inboxKeys,
  type Conversation,
  type Contact,
  type Message,
} from './api';

function formatTime(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

function ConversationListItem({
  conversation,
  selected,
  onClick,
}: {
  conversation: Conversation;
  selected: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation('inbox');

  return (
    <button
      onClick={onClick}
      className={`w-full p-3 border-b text-left hover:bg-muted/50 transition-colors ${
        selected ? 'bg-muted' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <p className="font-medium text-sm truncate">{conversation.id.slice(0, 8)}</p>
          {conversation.lastMessageAt && (
            <p className="text-xs text-muted-foreground">
              {formatTime(conversation.lastMessageAt)}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1">
          {conversation.unreadCount > 0 && (
            <Badge variant="default" className="text-xs">
              {conversation.unreadCount}
            </Badge>
          )}
          {conversation.status === 'closed' && (
            <Badge variant="secondary" className="text-xs">
              {t('closed')}
            </Badge>
          )}
          {conversation.searchMatch === 'translation' && (
            <Badge variant="outline" className="text-xs">
              {t('translations:matched_translation')}
            </Badge>
          )}
        </div>
      </div>
    </button>
  );
}

function MessageComposer({
  conversationId,
  channelId,
  windowExpiresAt,
  contactLocale,
  onSent,
}: {
  conversationId: string;
  channelId: string;
  windowExpiresAt: string | undefined;
  /** The contact's locale; the composer offers to translate the reply into it (§15.4). */
  contactLocale: string | undefined;
  onSent: () => void;
}) {
  const { t, i18n } = useTranslation('inbox');
  const { me } = useAuth();
  const [message, setMessage] = useState('');
  const [translateReply, setTranslateReply] = useState(false);
  // The translated reply awaiting confirmation; editable before it is sent.
  const [preview, setPreview] = useState<{ text: string; sourceLocale: string } | null>(null);
  const offerTranslation =
    me.features.translation.enabled &&
    !!contactLocale &&
    baseLanguage(contactLocale) !== baseLanguage(i18n.language);
  const [useTemplate, setUseTemplate] = useState(false);
  const [templateKey, setTemplateKey] = useState('');
  const [templateParams, setTemplateParams] = useState<string[]>([]);
  const [attachment, setAttachment] = useState<{ url: string; type: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isWindowClosed = !!windowExpiresAt && new Date(windowExpiresAt) < new Date();
  const canSendText = !isWindowClosed;
  const showTemplatePicker = useTemplate || isWindowClosed;

  const { data: templates } = useQuery({
    ...channelTemplatesQuery(channelId),
    enabled: showTemplatePicker,
  });

  const selectedTemplate = templates?.find(
    (tpl) => `${tpl.name}:${tpl.languageCode}` === templateKey,
  );

  const handleTemplateSelect = (key: string) => {
    setTemplateKey(key);
    const tpl = templates?.find((tp) => `${tp.name}:${tp.languageCode}` === key);
    setTemplateParams(tpl ? Array(tpl.parameterCount).fill('') : []);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const record = await uploadFile(file);
      const { url } = await filesApi.url(record.id, 'inline');
      setAttachment({ url, type: record.mime });
    } finally {
      setUploading(false);
    }
  };

  const translate = useMutation({
    mutationFn: () => inboxApi.translateReply(conversationId, message),
    onSuccess: (result) => setPreview({ text: result.text, sourceLocale: result.sourceLocale }),
  });

  const send = useMutation({
    mutationFn: () => {
      if (preview) {
        return inboxApi.sendMessage(conversationId, {
          type: 'text',
          text: preview.text,
          original: { text: message, locale: preview.sourceLocale },
          ...(attachment ? { attachments: [attachment] } : {}),
        });
      }
      if (useTemplate || isWindowClosed) {
        if (!selectedTemplate) throw new Error('no template selected');
        return inboxApi.sendMessage(conversationId, {
          type: 'template',
          template: {
            name: selectedTemplate.name,
            languageCode: selectedTemplate.languageCode,
            parameters: templateParams,
          },
        });
      }
      return inboxApi.sendMessage(conversationId, {
        type: 'text',
        ...(message.trim() ? { text: message } : {}),
        ...(attachment ? { attachments: [attachment] } : {}),
      });
    },
    onSuccess: () => {
      setMessage('');
      setPreview(null);
      setTemplateKey('');
      setTemplateParams([]);
      setAttachment(null);
      onSent();
    },
  });

  const canSendTemplate = !!selectedTemplate && templateParams.every((p) => p.trim());
  const canSend =
    useTemplate || isWindowClosed ? canSendTemplate : !!(message.trim() || attachment);
  // With "translate my reply" on, the first click previews; the second sends the translation.
  const wantsPreview =
    offerTranslation && translateReply && !useTemplate && !!message.trim() && !preview;
  const submit = () => (wantsPreview ? translate.mutate() : send.mutate());

  const templatePicker = (
    <div className="space-y-2">
      <select
        className="h-9 w-full rounded-md border bg-background px-2 text-sm"
        value={templateKey}
        onChange={(e) => handleTemplateSelect(e.target.value)}
      >
        <option value="">{t('select_template')}</option>
        {templates?.map((tpl) => (
          <option key={`${tpl.name}:${tpl.languageCode}`} value={`${tpl.name}:${tpl.languageCode}`}>
            {tpl.name} — {t('template_language', { language: tpl.languageCode })}
          </option>
        ))}
      </select>
      {templates && templates.length === 0 && (
        <p className="text-xs text-muted-foreground">{t('no_templates')}</p>
      )}
      {selectedTemplate &&
        templateParams.map((value, i) => (
          <Input
            key={i}
            placeholder={t('template_parameter', { n: i + 1 })}
            value={value}
            onChange={(e) => {
              const next = [...templateParams];
              next[i] = e.target.value;
              setTemplateParams(next);
            }}
          />
        ))}
    </div>
  );

  if (isWindowClosed) {
    return (
      <Card className="p-4 bg-muted/50">
        <p className="text-sm text-muted-foreground mb-3">{t('window_closed')}</p>
        <div className="space-y-2">
          {templatePicker}
          <Button
            size="sm"
            onClick={() => send.mutate()}
            disabled={send.isPending || !canSend}
            className="w-full"
          >
            {send.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t('send')}
              </>
            ) : (
              <>
                <Send className="mr-2 h-4 w-4" />
                {t('send')}
              </>
            )}
          </Button>
        </div>
        <ErrorAlert error={send.error} />
      </Card>
    );
  }

  return (
    <Card className="p-4 space-y-3">
      <div className="flex gap-2">
        <Checkbox
          id="use-template"
          checked={useTemplate}
          onCheckedChange={() => setUseTemplate(!useTemplate)}
        />
        <label htmlFor="use-template" className="text-sm cursor-pointer">
          {t('template')}
        </label>
      </div>

      {useTemplate ? (
        templatePicker
      ) : (
        <div className="space-y-2">
          <Input
            placeholder={t('compose')}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setPreview(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && canSendText && canSend) {
                e.preventDefault();
                submit();
              }
            }}
            disabled={!canSendText}
          />
          {offerTranslation && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="translate-reply"
                checked={translateReply}
                onCheckedChange={() => {
                  setTranslateReply(!translateReply);
                  setPreview(null);
                }}
              />
              <label htmlFor="translate-reply" className="text-sm cursor-pointer">
                {t('translations:composer.translate_reply', { locale: contactLocale })}
              </label>
            </div>
          )}
          {preview && (
            <div className="space-y-1 rounded border bg-muted/40 p-2">
              <p className="text-xs text-muted-foreground">
                {t('translations:composer.preview', { locale: contactLocale })}
              </p>
              <Textarea
                aria-label={t('translations:composer.preview', { locale: contactLocale })}
                value={preview.text}
                rows={3}
                onChange={(e) => setPreview({ ...preview, text: e.target.value })}
              />
            </div>
          )}
          {attachment && (
            <div className="flex items-center justify-between text-xs bg-muted rounded px-2 py-1">
              <span className="truncate">{attachment.type}</span>
              <button
                type="button"
                onClick={() => setAttachment(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                {t('remove_attachment')}
              </button>
            </div>
          )}
          <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileChange} />
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
          >
            <Paperclip className="mr-2 h-4 w-4" />
            {uploading ? t('uploading') : t('attach_file')}
          </Button>
        </div>
      )}

      <Button
        size="sm"
        onClick={submit}
        disabled={send.isPending || translate.isPending || !canSend}
        className="w-full"
      >
        {send.isPending || translate.isPending ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        ) : (
          <Send className="mr-2 h-4 w-4" />
        )}
        {wantsPreview
          ? t('translations:composer.preview_action')
          : preview
            ? t('translations:composer.send_translation')
            : t('send')}
      </Button>

      <ErrorAlert error={translate.error} />
      <ErrorAlert error={send.error} />
    </Card>
  );
}

function ConversationDetailPane({
  conversation,
  onRefresh,
}: {
  conversation: Record<string, unknown> & {
    id: string;
    status: string;
    channelId: string;
    assignedToId?: string | null;
    messages: Message[];
    windowExpiresAt?: string;
    contact?: Contact;
  };
  onRefresh: () => void;
}) {
  const { t } = useTranslation('inbox');
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { confirm } = useConfirm();
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const { data: users } = useQuery(usersQuery({}));

  const updateConversation = useMutation({
    mutationFn: (body: { status?: 'open' | 'closed'; assignedToId?: string | null }) =>
      inboxApi.updateConversation(conversation.id, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: inboxKeys.conversation(conversation.id) });
      queryClient.invalidateQueries({ queryKey: inboxKeys.conversations });
    },
  });

  const handleStatusChange = async (newStatus: 'open' | 'closed') => {
    const action = newStatus === 'closed' ? t('close') : t('reopen');
    const ok = await confirm({
      title: action,
      description: `${action}?`,
      confirmLabel: action,
    });
    if (ok) {
      updateConversation.mutate({ status: newStatus });
    }
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation.messages]);

  return (
    <div className="flex flex-col h-full bg-white border-r">
      {/* Header */}
      <div className="p-4 border-b space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">{t('conversation_detail')}</h3>
          <Badge variant={conversation.status === 'open' ? 'default' : 'secondary'}>
            {conversation.status === 'open' ? t('open') : t('closed')}
          </Badge>
        </div>

        {can('inbox.write') && (
          <div className="flex gap-2">
            {conversation.status === 'open' ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleStatusChange('closed')}
                disabled={updateConversation.isPending}
              >
                {t('close')}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleStatusChange('open')}
                disabled={updateConversation.isPending}
              >
                {t('reopen')}
              </Button>
            )}
          </div>
        )}

        {can('inbox.write') && (
          <div className="flex items-center gap-2">
            <label htmlFor="assign-to" className="text-xs text-muted-foreground">
              {t('assign')}
            </label>
            <select
              id="assign-to"
              className="h-9 flex-1 rounded-md border bg-background px-2 text-sm"
              value={conversation.assignedToId ?? ''}
              disabled={updateConversation.isPending}
              onChange={(e) => updateConversation.mutate({ assignedToId: e.target.value || null })}
            >
              <option value="">{t('unassigned')}</option>
              {users?.items.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {conversation.messages.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center">{t('no_messages')}</p>
        ) : (
          conversation.messages.map((msg: Message) => (
            <div
              key={msg.id}
              className={`flex ${msg.direction === 'inbound' ? 'justify-start' : 'justify-end'}`}
            >
              <div
                className={`max-w-xs rounded-lg p-3 ${
                  msg.direction === 'inbound' ? 'bg-muted' : 'bg-primary text-primary-foreground'
                }`}
              >
                <TranslatableText
                  value={msg.body}
                  locale={msg.bodyLocale}
                  entity={{ entityType: 'message', entityId: msg.id, field: 'body' }}
                  onChanged={onRefresh}
                />
                <p className="text-xs opacity-70 mt-1">{formatTime(msg.createdAt)}</p>
              </div>
            </div>
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Composer */}
      {can('inbox.write') && (
        <div className="p-4 border-t">
          <MessageComposer
            conversationId={conversation.id}
            channelId={conversation.channelId}
            windowExpiresAt={conversation.windowExpiresAt}
            contactLocale={conversation.contact?.sourceLocale}
            onSent={onRefresh}
          />
        </div>
      )}

      <ErrorAlert error={updateConversation.error} />
    </div>
  );
}

function ConversationDetailContactPanel({
  contact,
  onRefresh,
}: {
  contact: Contact | null | undefined;
  onRefresh: () => void;
}) {
  const { t } = useTranslation('inbox');

  if (!contact) {
    return (
      <div className="w-64 border-l p-4 space-y-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-32" />
      </div>
    );
  }

  return (
    <div className="w-64 border-l p-4 overflow-y-auto space-y-4">
      <div className="space-y-2">
        <h3 className="font-semibold flex items-center gap-2">
          <User className="h-4 w-4" />
          {t('contact')}
        </h3>
        <p className="text-sm text-muted-foreground break-words">{contact.name || t('contact')}</p>
      </div>

      {contact.picture && (
        <img src={contact.picture} alt={contact.name || 'contact'} className="w-full rounded" />
      )}

      {contact.sourceLocale && (
        <div>
          <p className="text-xs text-muted-foreground">{t('contact')} Locale</p>
          <p className="text-sm">{contact.sourceLocale}</p>
        </div>
      )}

      {contact.timezone && (
        <div>
          <p className="text-xs text-muted-foreground">Timezone</p>
          <p className="text-sm">{contact.timezone}</p>
        </div>
      )}

      {contact.notes && (
        <div>
          <p className="text-xs text-muted-foreground">Notes</p>
          <TranslatableText
            value={contact.notes}
            locale={contact.notesLocale}
            entity={{ entityType: 'contact', entityId: contact.id, field: 'notes' }}
            onChanged={onRefresh}
          />
        </div>
      )}
    </div>
  );
}

export function InboxPage() {
  const { t, i18n } = useTranslation('inbox');
  const { can, me } = useAuth();
  // Bodies and notes come with their translations into the viewer's locale while translation is on.
  const translateInto = me.features.translation.enabled ? baseLanguage(i18n.language) : undefined;
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState({});
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);

  const { data: conversationsData, isPending: isPendingConversations } = useInfiniteQuery(
    conversationsQuery(filters),
  );

  // When a conversation is selected, fetch its details
  const selectedConversationQuery = selectedConversationId
    ? conversationQuery(selectedConversationId, translateInto)
    : (queryOptions({
        queryKey: ['inbox', 'conversation', 'placeholder'] as const,
        queryFn: async () => null,
        enabled: false,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      }) as any);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: selectedConversation } = useQuery(selectedConversationQuery) as any;

  // Subscribe to real-time updates
  useTenantEvents(['inbox']);

  const conversations = conversationsData?.pages.flatMap((page) => page.items) ?? [];

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: inboxKeys.conversations });
    if (selectedConversationId) {
      queryClient.invalidateQueries({ queryKey: inboxKeys.conversation(selectedConversationId) });
    }
  };

  if (!can('inbox.read')) {
    return (
      <div className="space-y-6">
        <PageHeader title={t('title')} />
        <Card className="p-6 text-center">
          <p className="text-muted-foreground">{t('common:forbidden.description')}</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col space-y-4">
      <PageHeader title={t('title')} description={t('description')} />

      <div className="flex flex-1 gap-4 min-h-0">
        {/* Left pane: Conversations list */}
        <Card className="w-80 flex flex-col">
          <div className="p-4 border-b space-y-3">
            <h2 className="font-semibold flex items-center gap-2">
              <MessageCircle className="h-4 w-4" />
              {t('conversations')}
            </h2>
            <Input
              placeholder={t('search_placeholder')}
              onChange={(e) => setFilters({ ...filters, search: e.target.value || undefined })}
            />
          </div>

          {isPendingConversations ? (
            <div className="p-4 space-y-2">
              {[...Array(3)].map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : conversations.length === 0 ? (
            <div className="p-4 text-center text-sm text-muted-foreground">
              {t('no_conversations')}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto">
              {conversations.map((conv) => (
                <ConversationListItem
                  key={conv.id}
                  conversation={conv}
                  selected={conv.id === selectedConversationId}
                  onClick={() => setSelectedConversationId(conv.id)}
                />
              ))}
            </div>
          )}
        </Card>

        {/* Middle pane: Conversation detail */}
        {selectedConversation ? (
          <div className="flex-1 flex flex-col min-w-0">
            <ConversationDetailPane conversation={selectedConversation} onRefresh={handleRefresh} />
          </div>
        ) : (
          <Card className="flex-1 flex items-center justify-center">
            <p className="text-muted-foreground">{t('select_conversation')}</p>
          </Card>
        )}

        {/* Right pane: Contact */}
        {selectedConversation && (
          <ConversationDetailContactPanel
            contact={selectedConversation.contact}
            onRefresh={handleRefresh}
          />
        )}
      </div>
    </div>
  );
}
