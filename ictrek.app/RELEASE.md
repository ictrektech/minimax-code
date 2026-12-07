# MiniMax Code VOS release

This fork publishes the VOS application package only. The upstream CLI, Python
SDK, performance and issue-triage workflows are not part of this repository,
so there is no npm or PyPI publication path here: every release goes through
the two stages below.

The release has two stages. The first produces the container images and
records them in the Feishu release table; the second turns a version tag
into a published VOS app package.

| Stage | Where | Produces |
| --- | --- | --- |
| Image build | build host (`tc232` for AMD64, `tc192` for ARM64) | `swr.cn-southwest-2.myhuaweicloud.com/ictrek/minimax-code:<arch>_<date>` and a Feishu row |
| Package publish | GitHub Actions | `minimax-code_<version>_pull.tar` and a VOS App Store release |

## Version numbering

The package version is the upstream MiniMax Code version plus a VOS
revision: `<upstream>-vos.<NN>`.

- `NN` starts at `01` and never exceeds `99`.
- A new upstream **major** version starts a new series at `01`.
- A rebuild of the same upstream, or a minor/patch upstream bump, continues
  the current series.

`scripts/vos_version.py` owns the rule:

```bash
python3 ictrek.app/scripts/vos_version.py next          # print the next version
python3 ictrek.app/scripts/vos_version.py check 3.1.24-vos.01
```

`ictrek.app/UPSTREAM_VERSION` holds the MiniMax Code product version the
package tracks (3.1.24 today, the version the desktop application reports).
`ictrek.app/VERSION` holds that upstream version until the first VOS
release; `scripts/update_version.sh` turns it into the released version.

## Stage 1: build the images

Build on the host that matches the architecture. The source is synced
from the local checkout; the remote host never runs git.

```bash
# local
rsync -a --exclude .git --exclude node_modules --exclude dist \
  apps/minimax-code/ tc232:~/dev/repos/minimax-code/

# remote (AMD64)
cd ~/dev/repos/minimax-code
MINIMAX_CODE_SOURCE_REVISION=$(git -C <local> rev-parse HEAD) \
  ./build_image.sh --target amd --tag-suffix $(git -C <local> rev-parse --short HEAD)

# remote (ARM64) — the same command with tc192 and --target arm
```

`build_image.sh` pushes the image to SWR and writes the tag into the
`minimax-code` column of the Feishu release table, on every sheet that
matches the architecture. `--no-push` and `--no-feishu` restrict what it
does; `--tag-suffix` keeps two builds on the same day distinguishable.

## Stage 2: publish the app package

Commit the application code, then:

```bash
./ictrek.app/scripts/update_version.sh
```

The script bumps `ictrek.app/VERSION`, commits it, and pushes the
`vos-minimax-code-v<version>` trigger tag. GitHub Actions then:

1. reads the image tags from the Feishu release table,
2. renders the package and validates it,
3. creates the GitHub release `v<version>` with the package attached,
4. publishes the package to the VOS App Store over the SSH tunnel.

The workflow needs four repository secrets:

| Secret | Source |
| --- | --- |
| `FEISHU_APP_ID` | `~/.feishu.json` |
| `FEISHU_APP_SECRET` | `~/.feishu.json` |
| `APPSTORE_IP` | `~/.ictrek.json` |
| `APPSTORE_TOKEN` | `~/.ictrek.json` |

The Feishu spreadsheet token is a public document identifier, not a
credential: `scripts/package.sh` already carries the default, so no
repository secret is needed for it.

## Package layout

The outer archive contains exactly one file, `app.tar.gz`. That archive
holds the application definition:

```
app.tar.gz
├── .env                  # image references, resolved from the release table
├── manifest.yml          # id, version, profiles, storage, oauth2 client
├── docker-compose.yml    # one service per architecture profile
├── configs.yml           # install-time parameters
├── routers.yml           # the application page
├── icon.png              # 256x256 RGBA
├── README.zh-CN.md
└── README.en.md
```

`scripts/package.sh` refuses to produce a package that breaks one of the
platform contracts:

- `__APP_VERSION__` must be rendered in every staged file.
- `docker-compose.yml` must not keep a `${..._IMAGE}` placeholder.
- Traefik v3 needs `HeaderRegexp`, never `HeadersRegexp`.
- the compose file must mount `${VOS_APP_STORAGE_PATH}/data` at `/data`.
- the manifest may only declare V-Scheduler as an app dependency, and
  must declare exactly the `amd-cpu` and `arm-cpu` profiles.
- `icon.png` must be a 256x256 8-bit RGBA PNG.

## Local check

```bash
python3 -m pip install pyyaml
./ictrek.app/scripts/package.sh
```

The script reads the image tags from the Feishu table, so it needs the
Feishu credentials on the machine that runs it
(`~/.feishu.components.json` or `~/.feishu.json`).
