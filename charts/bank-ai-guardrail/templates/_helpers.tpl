{{- define "blue.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "blue.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- $name := default .Chart.Name .Values.nameOverride -}}
{{- if contains $name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{- define "blue.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "blue.labels" -}}
helm.sh/chart: {{ include "blue.chart" . }}
app.kubernetes.io/name: {{ include "blue.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

{{- define "blue.selectorLabels" -}}
app.kubernetes.io/name: {{ include "blue.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{- define "blue.componentName" -}}
{{- printf "%s-%s" (include "blue.fullname" .root) .component | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "blue.secretName" -}}
{{- if .Values.secrets.existingSecret -}}
{{- .Values.secrets.existingSecret -}}
{{- else -}}
{{- printf "%s-secrets" (include "blue.fullname" .) | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "blue.image" -}}
{{- printf "%s:%s" .image.repository (.image.tag | default "latest") -}}
{{- end -}}

{{- define "blue.imagePullSecrets" -}}
{{- with .Values.imagePullSecrets }}
imagePullSecrets:
{{- toYaml . | nindent 2 }}
{{- end }}
{{- end -}}

{{- define "blue.secretValue" -}}
{{- $value := .value | default "" -}}
{{- if $value -}}
{{- $value -}}
{{- else -}}
{{- $existing := lookup "v1" "Secret" .root.Release.Namespace (include "blue.secretName" .root) -}}
{{- if and $existing $existing.data (hasKey $existing.data .key) -}}
{{- index $existing.data .key | b64dec -}}
{{- else -}}
{{- $gen := .generator | default "random" -}}
{{- if eq $gen "master" -}}sk-{{ randAlphaNum 40 | lower }}
{{- else if eq $gen "hex64" -}}{{ randAlphaNum 32 | sha256sum }}
{{- else if eq $gen "langfusePk" -}}pk-lf-{{ randAlphaNum 20 | lower }}
{{- else if eq $gen "langfuseSk" -}}sk-lf-{{ randAlphaNum 40 | lower }}
{{- else if eq $gen "empty" -}}
{{- else -}}{{ randAlphaNum 32 | lower }}{{- end -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{- define "blue.dbUrl" -}}
{{- printf "postgresql://%s:%s@%s:5432/%s" .user .password .host .db -}}
{{- end -}}
