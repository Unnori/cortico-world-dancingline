@echo off
setlocal

where cl >nul 2>nul
if not errorlevel 1 goto :vc_ready

set "VCVARS="
set "VS_INST="
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if exist "%VSWHERE%" (
  "%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath > "%TEMP%\dl_vswhere.tmp" 2>nul
  set /p VS_INST=<"%TEMP%\dl_vswhere.tmp"
  del /q "%TEMP%\dl_vswhere.tmp" >nul 2>nul
)
if defined VS_INST if exist "%VS_INST%\VC\Auxiliary\Build\vcvars64.bat" set "VCVARS=%VS_INST%\VC\Auxiliary\Build\vcvars64.bat"
if not defined VCVARS if exist "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" set "VCVARS=C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat"
if not defined VCVARS if exist "C:\Program Files\Microsoft Visual Studio\2022\Enterprise\VC\Auxiliary\Build\vcvars64.bat" set "VCVARS=C:\Program Files\Microsoft Visual Studio\2022\Enterprise\VC\Auxiliary\Build\vcvars64.bat"
if not defined VCVARS if exist "C:\Program Files\Microsoft Visual Studio\2022\Professional\VC\Auxiliary\Build\vcvars64.bat" set "VCVARS=C:\Program Files\Microsoft Visual Studio\2022\Professional\VC\Auxiliary\Build\vcvars64.bat"
if not defined VCVARS if exist "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" set "VCVARS=C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
if not defined VCVARS (
  echo ERROR: Visual Studio C++ x64 build tools not found.
  exit /b 1
)
call "%VCVARS%" || exit /b 1

:vc_ready
if not exist "%~dp0build" mkdir "%~dp0build"
pushd "%~dp0build"
ml64 /nologo /c /Fo proxy_x64.obj ..\src\proxy_x64.asm || exit /b 1
rc /nologo /fo companion.res ..\src\companion.rc || exit /b 1
cl /nologo /O2 /MT /W3 /I..\third_party\minhook\include /c ^
  ..\third_party\minhook\src\buffer.c ^
  ..\third_party\minhook\src\hook.c ^
  ..\third_party\minhook\src\trampoline.c ^
  ..\third_party\minhook\src\hde\hde64.c || exit /b 1
cl /nologo /O2 /EHsc /std:c++17 /utf-8 /MT /W3 /I..\third_party\minhook\include /c ^
  ..\src\proxy.cpp ^
  ..\src\il2cpp_bridge.cpp ^
  ..\src\bridge_io.cpp ^
  ..\src\companion_ui.cpp ^
  ..\src\gameplay_tracker.cpp ^
  ..\src\dllmain.cpp || exit /b 1
link /nologo /DLL /OUT:hid.dll ^
  companion.res ^
  dllmain.obj proxy.obj proxy_x64.obj ^
  il2cpp_bridge.obj bridge_io.obj companion_ui.obj gameplay_tracker.obj ^
  buffer.obj hook.obj trampoline.obj hde64.obj ^
  user32.lib winhttp.lib || exit /b 1
popd

if not exist "%~dp0package\dl_companion\expressions" mkdir "%~dp0package\dl_companion\expressions"
copy /Y "%~dp0build\hid.dll" "%~dp0package\hid.dll" > nul || exit /b 1
if exist "%~dp0assets\companion.png" copy /Y "%~dp0assets\companion.png" "%~dp0package\dl_companion\companion.png" > nul || exit /b 1
if exist "%~dp0assets\expressions\*.png" copy /Y "%~dp0assets\expressions\*.png" "%~dp0package\dl_companion\expressions\" > nul || exit /b 1

echo BUILD OK: %~dp0package\hid.dll
