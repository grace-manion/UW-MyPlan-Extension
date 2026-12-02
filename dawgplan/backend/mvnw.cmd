@echo off
setlocal
set MAVEN_VERSION=3.9.9
if defined MAVEN_USER_HOME (
  set MAVEN_USER_DIR=%MAVEN_USER_HOME%
) else (
  set MAVEN_USER_DIR=%USERPROFILE%\.m2
)
set MAVEN_HOME_DIR=%MAVEN_USER_DIR%\wrapper\dists\apache-maven-%MAVEN_VERSION%
if exist "%MAVEN_HOME_DIR%\bin\mvn.cmd" goto run_maven

set TEMP_DIR=%TEMP%\dawgplan-maven-%RANDOM%
mkdir "%TEMP_DIR%" || exit /b 1
curl.exe --fail --location --silent --show-error "https://archive.apache.org/dist/maven/maven-3/%MAVEN_VERSION%/binaries/apache-maven-%MAVEN_VERSION%-bin.tar.gz" --output "%TEMP_DIR%\maven.tar.gz"
if errorlevel 1 goto download_failed
mkdir "%TEMP_DIR%\distribution"
tar.exe -xzf "%TEMP_DIR%\maven.tar.gz" -C "%TEMP_DIR%\distribution" --strip-components=1
if errorlevel 1 goto download_failed
for %%I in ("%MAVEN_HOME_DIR%\..") do if not exist "%%~I" mkdir "%%~I"
move "%TEMP_DIR%\distribution" "%MAVEN_HOME_DIR%" >nul
if errorlevel 1 if not exist "%MAVEN_HOME_DIR%\bin\mvn.cmd" goto download_failed
rmdir /s /q "%TEMP_DIR%"

:run_maven
call "%MAVEN_HOME_DIR%\bin\mvn.cmd" %*
exit /b %errorlevel%

:download_failed
echo Could not install Maven %MAVEN_VERSION% for the wrapper.
if exist "%TEMP_DIR%" rmdir /s /q "%TEMP_DIR%"
exit /b 1
