; Register Cooper / Cooper Beta as a web browser in Windows Default Apps (per-user HKCU).
!macro customInstall
  !define COOPER_PROG_ID "${APP_ID}.URL"
  !define COOPER_START_MENU "Software\Clients\StartMenuInternet\${PRODUCT_NAME}"
  !define COOPER_CAPS "${COOPER_START_MENU}\Capabilities"

  ; ProgId for HTTP/HTTPS URLs and HTML documents
  WriteRegStr HKCU "Software\Classes\${COOPER_PROG_ID}" "" "${PRODUCT_NAME} HTML Document"
  WriteRegStr HKCU "Software\Classes\${COOPER_PROG_ID}\DefaultIcon" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr HKCU "Software\Classes\${COOPER_PROG_ID}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" -- "%1"'

  ; StartMenuInternet browser registration
  WriteRegStr HKCU "${COOPER_START_MENU}" "" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${COOPER_START_MENU}\DefaultIcon" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr HKCU "${COOPER_START_MENU}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'

  ; Browser capabilities
  WriteRegStr HKCU "${COOPER_CAPS}" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${COOPER_CAPS}" "ApplicationDescription" "A browser where every click shapes your path."
  WriteRegStr HKCU "${COOPER_CAPS}" "ApplicationIcon" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'

  WriteRegStr HKCU "${COOPER_CAPS}\URLAssociations" "http" "${COOPER_PROG_ID}"
  WriteRegStr HKCU "${COOPER_CAPS}\URLAssociations" "https" "${COOPER_PROG_ID}"

  WriteRegStr HKCU "${COOPER_CAPS}\FileAssociations" ".htm" "${COOPER_PROG_ID}"
  WriteRegStr HKCU "${COOPER_CAPS}\FileAssociations" ".html" "${COOPER_PROG_ID}"
  WriteRegStr HKCU "${COOPER_CAPS}\FileAssociations" ".shtml" "${COOPER_PROG_ID}"
  WriteRegStr HKCU "${COOPER_CAPS}\FileAssociations" ".xhtml" "${COOPER_PROG_ID}"
  WriteRegStr HKCU "${COOPER_CAPS}\FileAssociations" ".xht" "${COOPER_PROG_ID}"

  ; Expose in Windows Settings -> Default apps
  WriteRegStr HKCU "Software\RegisteredApplications" "${PRODUCT_NAME}" "${COOPER_CAPS}"

  ; Notify Windows Shell so Default Apps picks up the registration immediately
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'

  !undef COOPER_CAPS
  !undef COOPER_START_MENU
  !undef COOPER_PROG_ID
!macroend

!macro customUnInstall
  !define COOPER_PROG_ID "${APP_ID}.URL"
  !define COOPER_START_MENU "Software\Clients\StartMenuInternet\${PRODUCT_NAME}"

  DeleteRegValue HKCU "Software\RegisteredApplications" "${PRODUCT_NAME}"
  DeleteRegKey HKCU "${COOPER_START_MENU}"
  DeleteRegKey HKCU "Software\Classes\${COOPER_PROG_ID}"

  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'

  !undef COOPER_START_MENU
  !undef COOPER_PROG_ID
!macroend
