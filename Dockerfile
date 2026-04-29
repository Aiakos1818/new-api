# syntax=docker/dockerfile:1

FROM oven/bun:1 AS builder

WORKDIR /build

# 先复制依赖文件，利用层缓存
COPY web/default/package.json web/default/bun.lock ./
RUN bun install --frozen-lockfile

# 复制源码
COPY ./web/default .
COPY ./VERSION .

# 构建前端
ARG VERSION
ARG VITE_REACT_APP_VERSION
RUN DISABLE_ESLINT_PLUGIN='true' VITE_REACT_APP_VERSION=${VITE_REACT_APP_VERSION:-$(cat VERSION)} bun run build

FROM oven/bun:1 AS builder-classic

WORKDIR /build

# 先复制依赖文件，利用层缓存
COPY web/classic/package.json web/classic/bun.lock ./
RUN bun install --frozen-lockfile

# 复制源码
COPY ./web/classic .
COPY ./VERSION .

# 构建前端
ARG VERSION
ARG VITE_REACT_APP_VERSION
RUN VITE_REACT_APP_VERSION=${VITE_REACT_APP_VERSION:-$(cat VERSION)} bun run build

FROM golang:1.26.1-alpine AS builder2

# 设置 Go 代理和编译环境
ARG GOPROXY=https://goproxy.cn,direct
ENV GOPROXY=${GOPROXY}
ENV GO111MODULE=on CGO_ENABLED=0

ARG TARGETOS
ARG TARGETARCH
ENV GOOS=${TARGETOS:-linux} GOARCH=${TARGETARCH:-amd64}
ENV GOEXPERIMENT=greenteagc

WORKDIR /build

# 先复制 go.mod/go.sum 下载依赖（利用缓存）
ADD go.mod go.sum ./
RUN go mod download

# 复制源码
COPY . .
COPY --from=builder /build/dist ./web/default/dist
COPY --from=builder-classic /build/dist ./web/classic/dist
COPY ./VERSION .

# 构建二进制文件
ARG VERSION
RUN go mod tidy && go build -ldflags "-s -w -X 'github.com/QuantumNous/new-api/common.Version=${VERSION}'" -o new-api

FROM debian:bookworm-slim

# 安装运行时依赖
RUN apt-get update && \
    apt-get install -y --no-install-recommends ca-certificates tzdata libasan8 wget && \
    rm -rf /var/lib/apt/lists/* && \
    update-ca-certificates

# 复制二进制文件
COPY --from=builder2 /build/new-api /new-api

EXPOSE 3000
WORKDIR /data
ENTRYPOINT ["/new-api"]