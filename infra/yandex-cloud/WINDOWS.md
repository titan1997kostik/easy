# Запуск Easy 2.0 на Windows

Все команды ниже выполняются в обычном Windows PowerShell. Для установки программ может потребоваться разрешение Windows UAC.

## 1. Открой PowerShell

Нажми Win, набери PowerShell и открой Windows PowerShell или PowerShell 7.

Проверь наличие WinGet:

```powershell
winget --version
```

Если команда не найдена, обнови/установи «Установщик приложений (App Installer)» из Microsoft Store.

## 2. Установи Git и Terraform

```powershell
winget install --id Git.Git -e --source winget
winget install --id Hashicorp.Terraform -e
```

После завершения закрой PowerShell и открой его заново. Проверь:

```powershell
git --version
terraform version
```

Нужен Terraform 1.11.0 или новее. В конфигурации закреплён Yandex Terraform provider 0.258.0 (он устанавливается автоматически командой terraform init). Если WinGet не найдёт Terraform, скачай Windows AMD64 zip с официальной страницы HashiCorp:
https://developer.hashicorp.com/terraform/install

Распакуй terraform.exe в папку, которая добавлена в PATH, например C:\\Tools\\Terraform, затем снова открой PowerShell.

## 3. Установи Yandex Cloud CLI

В PowerShell выполни официальную команду установки из документации Yandex Cloud:

```powershell
Invoke-Expression (New-Object System.Net.WebClient).DownloadString('https://storage.yandexcloud.net/yandexcloud-yc/install.ps1')
```

Когда установщик спросит:

```text
Add yc installation dir to your PATH? [Y/n]
```

Введи Y.

Если PowerShell не разрешает выполнять установочный скрипт, не меняй политику выполнения для всего компьютера. Посмотри ограничения командой Get-ExecutionPolicy -List; при ограничениях организации потребуется согласование с администратором или установка CLI без скрипта по официальной инструкции:
https://yandex.cloud/ru/docs/cli/operations/install-cli

## 4. Войди в Yandex Cloud

```powershell
yc init
```

Откроется браузер. Войди в тот Yandex ID, которому принадлежит облако Easy. В мастере выбери российское облако с ID:

```text
b1gqbp89r7p9jt0khnf4
```

и каталог:

```text
b1g58ujr40mhcko2gtsh
```

После завершения можно явно задать их в активном профиле:

```powershell
yc config set cloud-id b1gqbp89r7p9jt0khnf4
yc config set folder-id b1g58ujr40mhcko2gtsh
```

Проверь, что CLI может получить временный токен:

```powershell
yc --version
yc iam create-token | Out-Null
```

Если вторая команда завершилась без ошибки, авторизация работает. Сам токен никуда не копируй и не отправляй.

Пользователь, под которым выполнен вход, должен иметь права создавать ресурсы VPC, Managed PostgreSQL, Object Storage, Container Registry и сервисные аккаунты в указанном каталоге, а также назначать нужные роли. Если прав недостаточно, остановись и пришли текст ошибки, предварительно удалив из него токены и секреты.

## 5. Скачай ветку Easy 2.0

```powershell
New-Item -ItemType Directory -Force C:\Projects | Out-Null
Set-Location C:\Projects
git clone --branch easy-v2/yandex-cloud --single-branch https://github.com/titan1997kostik/easy.git
Set-Location C:\Projects\easy\infra\yandex-cloud
```

## 6. Сначала запусти только проверку плана

```powershell
.\deploy.ps1
```

Скрипт:
1. Проверит Yandex CLI/Terraform и авторизацию.
2. Запросит пароль PostgreSQL дважды через защищённый ввод.
3. Выполнит terraform init, terraform fmt, terraform validate.
4. Сформирует terraform plan и покажет, какие ресурсы будут созданы.
5. Не создаст инфраструктуру, пока ты явно не введёшь CREATE.

**На первом запуске не вводи CREATE, пока мы не посмотрим план и не проверим прогноз стоимости.** После появления плана скопируй сюда текст операций Terraform (resource names/actions) и ошибки, если они будут. Не присылай пароль, IAM-токен, terraform.tfstate, *.tfplan или содержимое .terraform.

## 7. Важные замечания

- Скрипт не меняет старый Easy, Firebase или Android-приложение.
- PostgreSQL и бакет защищены от случайного удаления, но сами ресурсы платные.
- Сначала мы проверим план и цены; реальное создание ресурсов будет отдельным подтверждённым действием.
- Не открывай и не публикуй файлы terraform.tfstate/*.tfplan: Terraform state может содержать внутренние параметры инфраструктуры.
