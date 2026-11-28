@echo off
setlocal
call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" || exit /b 1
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
