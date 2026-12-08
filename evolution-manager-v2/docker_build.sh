#!/bin/bash
VERSION=$1

# O Manager vai embutido na imagem da API (manager/dist); esta imagem separada e so para teste local.
docker build -t evolution-manager:${VERSION} .
