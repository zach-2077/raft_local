import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Button,
  Field,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectList,
  SelectTrigger,
  SelectValue,
  Spinner,
  Status,
  TextMono,
  TextSans,
  useTheme,
} from "@botiverse/raft-ui";
import { Check, Cpu, RefreshCw } from "lucide-react";
import type {
  RuntimeAvailability,
  RuntimeModelCatalog,
  RuntimeModelOption,
  SessionIsolationLevel,
} from "@shared/models";
import { useI18n } from "../i18n";

const DEFAULT_MODEL_SENTINEL = "__runtime_default__";
const CUSTOM_MODEL_SENTINEL = "__custom_model__";
const FALLBACK_EFFORTS = ["low", "medium", "high", "xhigh", "max"];

export interface RuntimeConfigValue {
  runtimeId: string;
  modelId: string | null;
  effort: string | null;
  serviceTier: string | null;
  sessionIsolation: SessionIsolationLevel;
}

export function RuntimeConfigFields({
  runtimes,
  cwd,
  value,
  previousSessionIsolation,
  onChange,
}: {
  runtimes: RuntimeAvailability[];
  cwd: string;
  value: RuntimeConfigValue;
  previousSessionIsolation?: SessionIsolationLevel;
  onChange: (next: RuntimeConfigValue) => void;
}) {
  const { resolvedMode } = useTheme();
  const { t } = useI18n();
  const [catalog, setCatalog] = useState<RuntimeModelCatalog | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [customMode, setCustomMode] = useState(false);

  const fetchCatalog = useCallback(async (rtId: string, dir: string) => {
    setLoadingModels(true);
    try {
      const res = await window.raftLocal.listRuntimeModels(rtId, dir);
      setCatalog(res);
    } catch (err) {
      setCatalog({
        runtimeId: rtId,
        status: "unavailable",
        detail: err instanceof Error ? err.message : String(err),
        models: [],
      });
    } finally {
      setLoadingModels(false);
    }
  }, []);

  useEffect(() => {
    void fetchCatalog(value.runtimeId, cwd);
  }, [value.runtimeId, fetchCatalog]);

  const models: RuntimeModelOption[] = catalog?.models ?? [];

  const matchedModel = useMemo(
    () => (value.modelId ? (models.find((m) => m.id === value.modelId) ?? null) : null),
    [models, value.modelId],
  );

  useEffect(() => {
    if (value.modelId && models.length > 0 && !models.some((m) => m.id === value.modelId)) {
      setCustomMode(true);
    }
  }, [models, value.modelId]);

  const effortOptions = useMemo(() => {
    if (matchedModel && matchedModel.effortLevels.length > 0) {
      return matchedModel.effortLevels;
    }
    const union = new Set<string>();
    for (const m of models) {
      for (const lv of m.effortLevels) union.add(lv);
    }
    return union.size > 0 ? [...union] : FALLBACK_EFFORTS;
  }, [matchedModel, models]);

  const serviceTierOptions = useMemo(() => {
    if (matchedModel && matchedModel.serviceTiers.length > 0) {
      return matchedModel.serviceTiers;
    }
    const union = new Set<string>();
    for (const m of models) {
      for (const tier of m.serviceTiers) union.add(tier);
    }
    return [...union];
  }, [matchedModel, models]);

  const defaultModelLabel = t(
    "默认模型 (跟随 CLI 配置)",
    "Default model (follow CLI config)",
  );
  const customModelLabel = t("自定义输入模型 ID…", "Custom model ID…");

  const selectItems = useMemo(() => {
    const map: Record<string, string> = {
      [DEFAULT_MODEL_SENTINEL]: defaultModelLabel,
    };
    for (const m of models) {
      const prefix = m.providerName ? `${m.providerName} / ` : "";
      const sub =
        m.resolvedId && m.resolvedId !== m.displayName && m.resolvedId !== m.id
          ? ` · ${m.resolvedId}`
          : "";
      map[m.id] = `${prefix}${m.displayName}${sub}`;
    }
    map[CUSTOM_MODEL_SENTINEL] = customModelLabel;
    return map;
  }, [models, defaultModelLabel, customModelLabel]);

  const selectValue = customMode
    ? CUSTOM_MODEL_SENTINEL
    : value.modelId && models.some((m) => m.id === value.modelId)
      ? value.modelId
      : DEFAULT_MODEL_SENTINEL;

  return (
    <div className="space-y-3">
      <Field>
        <FieldLabel>{t("本地运行时", "Local Runtime")}</FieldLabel>
        <div className="grid grid-cols-2 gap-2 pt-1">
          {runtimes.map((rt) => {
            const selected = value.runtimeId === rt.id;
            const iconSrc = resolvedMode === "dark" ? rt.iconDark : rt.iconLight;
            return (
              <button
                key={rt.id}
                type="button"
                onClick={() => {
                  setCustomMode(false);
                  onChange({
                    runtimeId: rt.id,
                    modelId: null,
                    effort: null,
                    serviceTier: null,
                    sessionIsolation: value.sessionIsolation,
                  });
                }}
                className={`flex cursor-pointer items-center justify-between rounded-lg border-[1.5px] px-3 py-2 text-left transition-colors ${
                  selected
                    ? "border-line-field bg-fill-subtle"
                    : "border-line-seam bg-layer-canvas hover:bg-fill-subtle"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {iconSrc ? (
                    <img src={iconSrc} alt="" className="size-4 shrink-0" />
                  ) : (
                    <Cpu className="size-4 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{rt.label}</div>
                    <TextMono size="meta" variant="note" className="truncate">
                      {rt.available ? rt.detail : t("未安装", "Not installed")}
                    </TextMono>
                  </div>
                </div>
                <Status
                  presence={rt.available ? "online" : "offline"}
                  size="xs"
                />
              </button>
            );
          })}
        </div>
      </Field>

      <Field>
        <div className="flex items-center justify-between">
          <FieldLabel>{t("模型 (Model)", "Model")}</FieldLabel>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={loadingModels}
            onClick={() => void fetchCatalog(value.runtimeId, cwd)}
          >
            {loadingModels ? (
              <Spinner className="mr-1 size-3" />
            ) : (
              <RefreshCw className="mr-1 size-3" />
            )}
            {t("刷新模型列表", "Refresh models")}
          </Button>
        </div>

        {models.length > 0 ? (
          <div className="space-y-2 pt-1">
            <Select
              chrome="field"
              items={selectItems}
              value={selectValue}
              onValueChange={(nextVal) => {
                if (!nextVal) return;
                if (nextVal === CUSTOM_MODEL_SENTINEL) {
                  setCustomMode(true);
                  return;
                }
                setCustomMode(false);
                const chosenId = nextVal === DEFAULT_MODEL_SENTINEL ? null : nextVal;
                const chosenModel = chosenId
                  ? models.find((m) => m.id === chosenId)
                  : null;
                const nextEffort =
                  value.effort &&
                  chosenModel &&
                  chosenModel.effortLevels.length > 0 &&
                  !chosenModel.effortLevels.includes(value.effort)
                    ? (chosenModel.defaultEffort ?? null)
                    : value.effort;
                onChange({
                  ...value,
                  modelId: chosenId,
                  effort: nextEffort,
                });
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectList>
                  <SelectItem value={DEFAULT_MODEL_SENTINEL}>
                    <SelectItemIndicator>
                      <Check className="size-3.5" />
                    </SelectItemIndicator>
                    <SelectItemText>{selectItems[DEFAULT_MODEL_SENTINEL]}</SelectItemText>
                  </SelectItem>

                  {models.map((m) => (
                    <SelectItem
                      key={m.id}
                      value={m.id}
                      disabled={Boolean(m.disabledReason)}
                    >
                      <SelectItemIndicator>
                        <Check className="size-3.5" />
                      </SelectItemIndicator>
                      <SelectItemText>{selectItems[m.id]}</SelectItemText>
                    </SelectItem>
                  ))}

                  <SelectItem value={CUSTOM_MODEL_SENTINEL}>
                    <SelectItemIndicator>
                      <Check className="size-3.5" />
                    </SelectItemIndicator>
                    <SelectItemText>{selectItems[CUSTOM_MODEL_SENTINEL]}</SelectItemText>
                  </SelectItem>
                </SelectList>
              </SelectContent>
            </Select>

            {customMode ? (
              <Input
                placeholder={t(
                  "输入具体模型 ID（留空则使用默认模型）",
                  "Enter model ID (leave empty for default)",
                )}
                value={value.modelId ?? ""}
                onChange={(e) =>
                  onChange({
                    ...value,
                    modelId: e.target.value || null,
                  })
                }
              />
            ) : null}
          </div>
        ) : (
          <div className="space-y-1.5 pt-1">
            <Input
              placeholder={
                loadingModels
                  ? t(
                      "正在从本地 CLI 拉取可用模型…",
                      "Fetching available models from local CLI…",
                    )
                  : t(
                      "留空使用默认模型，或手动输入模型 ID",
                      "Leave empty for default model, or enter model ID",
                    )
              }
              value={value.modelId ?? ""}
              onChange={(e) =>
                onChange({
                  ...value,
                  modelId: e.target.value || null,
                })
              }
            />
            {catalog?.detail ? (
              <TextSans size="caption" variant="note">
                {catalog.detail}
              </TextSans>
            ) : null}
          </div>
        )}
      </Field>

      <Field>
        <FieldLabel>{t("思考强度 (Reasoning Effort)", "Reasoning Effort")}</FieldLabel>
        <div className="flex flex-wrap gap-1.5 pt-1">
          <Button
            type="button"
            size="xs"
            variant={value.effort === null ? "accent" : "outline"}
            onClick={() => onChange({ ...value, effort: null })}
          >
            {t("默认", "Default")}
            {matchedModel?.defaultEffort ? ` (${matchedModel.defaultEffort})` : ""}
          </Button>
          {effortOptions.map((lv) => (
            <Button
              key={lv}
              type="button"
              size="xs"
              variant={value.effort === lv ? "accent" : "outline"}
              onClick={() => onChange({ ...value, effort: lv })}
            >
              {lv}
            </Button>
          ))}
        </div>
      </Field>

      {serviceTierOptions.length > 0 || value.serviceTier ? (
        <Field>
          <FieldLabel>{t("服务速度档位 (Service Tier)", "Service Tier")}</FieldLabel>
          <div className="flex flex-wrap gap-1.5 pt-1">
            <Button
              type="button"
              size="xs"
              variant={value.serviceTier === null ? "accent" : "outline"}
              onClick={() => onChange({ ...value, serviceTier: null })}
            >
              {t("标准", "Standard")}
            </Button>
            {[
              ...new Set([
                ...serviceTierOptions,
                ...(value.serviceTier ? [value.serviceTier] : []),
              ]),
            ].map((tier) => (
              <Button
                key={tier}
                type="button"
                size="xs"
                variant={value.serviceTier === tier ? "accent" : "outline"}
                onClick={() => onChange({ ...value, serviceTier: tier })}
              >
                {tier}
              </Button>
            ))}
          </div>
        </Field>
      ) : null}

      <Field>
        <FieldLabel>
          {t("会话隔离级别 (Session Isolation)", "Session Isolation")}
        </FieldLabel>
        <div className="flex flex-wrap gap-1.5 pt-1">
          {(
            [
              { id: "none", label: t("不隔离", "No isolation") },
              { id: "channel", label: t("按频道隔离", "By channel") },
              { id: "thread", label: t("按话题隔离", "By thread") },
            ] as const
          ).map((opt) => (
            <Button
              key={opt.id}
              type="button"
              size="xs"
              data-testid={`dialog-isolation-${opt.id}`}
              variant={value.sessionIsolation === opt.id ? "accent" : "outline"}
              onClick={() => onChange({ ...value, sessionIsolation: opt.id })}
            >
              {opt.label}
            </Button>
          ))}
        </div>
        <TextSans size="caption" variant="note">
          {value.sessionIsolation === "none"
            ? t(
                "所有频道、私聊与话题共享同一个原生会话上下文（按序排队执行）。",
                "One shared native session across all channels, DMs, and threads (serialized).",
              )
            : value.sessionIsolation === "thread"
              ? t(
                  "每个话题 (Thread) 或任务各自拥有独立会话（支持同频道多话题并行），未进话题的顶层消息共享该频道/私聊的主会话。",
                  "Independent native session per thread or task (concurrent across threads); top-level messages share a main session per channel/DM.",
                )
              : t(
                  "每个频道或私聊各自拥有独立会话，同一频道内的话题共享上下文。",
                  "Independent native session per channel or DM; threads within a channel share context.",
                )}
        </TextSans>
        {previousSessionIsolation &&
        previousSessionIsolation !== value.sessionIsolation ? (
          <TextSans size="caption" variant="danger">
            {t(
              "提示：修改隔离级别将在保存时清空并重置该 Agent 已有的全部会话绑定。",
              "Note: Changing the isolation level will clear and reset all existing session bindings for this Agent when saved.",
            )}
          </TextSans>
        ) : null}
      </Field>
    </div>
  );
}
