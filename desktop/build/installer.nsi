!pragma warning disable 6010

Var newStartMenuLink
Var oldStartMenuLink
Var newDesktopLink
Var oldDesktopLink
Var oldShortcutName
Var oldMenuDirectory
Var appExe
Var launchLink

!include "common.nsh"
!include "MUI2.nsh"
!include "multiUser.nsh"
!include "allowOnlyOneInstallerInstance.nsh"

RequestExecutionLevel user

!include "assistedInstaller.nsh"
!insertmacro addLangs

Function .onInit
  Call setInstallSectionSpaceRequired
  SetOutPath $INSTDIR
  ${LogSet} on

  !insertmacro check64BitAndSetRegView
  ${IfNot} ${UAC_IsInnerInstance}
    !insertmacro ALLOW_ONLY_ONE_INSTALLER_INSTANCE
  ${EndIf}
  !insertmacro initMultiUser
FunctionEnd

!include "installUtil.nsh"
!include "installer.nsh"

Section "install" INSTALL_SECTION_ID
  InitPluginsDir

  ${IfNot} ${Silent}
    SetDetailsPrint none
  ${EndIf}

  StrCpy $appExe "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  !insertmacro setLinkVars

  ${IfNot} ${UAC_IsInnerInstance}
    !insertmacro CHECK_APP_RUNNING
  ${EndIf}

  Var /GLOBAL keepShortcuts
  StrCpy $keepShortcuts "false"

  SetOutPath $INSTDIR
  !insertmacro extractEmbeddedAppPackage
  WriteUninstaller "$INSTDIR\${UNINSTALL_FILENAME}"

  !insertmacro registryAddInstallInfo
  !insertmacro addStartMenuLink $keepShortcuts
  !insertmacro addDesktopLink $keepShortcuts

  ${If} ${FileExists} "$newStartMenuLink"
    StrCpy $launchLink "$newStartMenuLink"
  ${Else}
    StrCpy $launchLink "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${EndIf}
SectionEnd

Function setInstallSectionSpaceRequired
  !insertmacro setSpaceRequired ${INSTALL_SECTION_ID}
FunctionEnd

Function un.onInit
  SetShellVarContext current
  !insertmacro check64BitAndSetRegView
FunctionEnd

Section "Uninstall"
  SetShellVarContext current

  ; Close running instance if any
  nsExec::ExecToStack 'taskkill /F /IM "${APP_EXECUTABLE_FILENAME}"'
  Pop $0
  Pop $1

  ; Remove Desktop & Start Menu shortcuts
  Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
  Delete "$SMPROGRAMS\${SHORTCUT_NAME}.lnk"

  ; Remove Registry entries
  DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY}"
  DeleteRegKey HKCU "${INSTALL_REGISTRY_KEY}"

  ; Remove installed files & directory
  RMDir /r "$INSTDIR"
SectionEnd
