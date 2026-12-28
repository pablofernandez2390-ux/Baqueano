package uy.baqueano.app;

import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.webkit.ScriptHandler;
import androidx.webkit.UserAgentMetadata;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * El motor del navegador. Cada pestaña es una página de Android (WebView) que se muestra
 * en el hueco que deja la interfaz: la barra, las pestañas y el historial los dibuja app.js.
 */
@CapacitorPlugin(name = "Nav")
public class NavPlugin extends Plugin {

    private static final int VIVAS = 5;   // pestañas con la página en memoria; las demás se recuperan al volver a ellas

    private static class Pestana {
        String id;
        WebView w;
        String url = "";
        String pedida = "";
        boolean escritorio;
        boolean emergente;
        boolean fallo;
        long uso;
        Bundle guardado;
        ScriptHandler guion;
        UserAgentMetadata datosAgente;
    }

    private final Map<String, Pestana> pestanas = new LinkedHashMap<>();
    private final Map<String, String> pendientes = new HashMap<>();
    private Pestana activa = null;
    private FrameLayout marco;
    private boolean terceros = false;
    private int contador = 0;
    private FrameLayout completa = null;
    private WebChromeClient.CustomViewCallback alCerrarCompleta = null;
    private ActivityResultLauncher<Intent> elegirArchivo;
    private ValueCallback<Uri[]> esperaArchivo = null;

    /* Fuerza el ancho de computadora aunque el sitio pida el ancho del teléfono */
    private static final String ANCHO_PC =
        "(function(){if(window.top!==window)return;var A='width=1280';function p(){var l=document.querySelectorAll('meta[name=\"viewport\" i]');" +
        "for(var i=0;i<l.length;i++)if(l[i].content!==A)l[i].content=A;" +
        "if(!l.length&&document.head){var m=document.createElement('meta');m.name='viewport';m.content=A;document.head.appendChild(m)}}" +
        "var o=new MutationObserver(p);o.observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['content']});p();" +
        "addEventListener('load',function(){setTimeout(function(){o.disconnect()},4000)})})()";

    @Override
    public void load() {
        elegirArchivo = getBridge().registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), r -> {
            ValueCallback<Uri[]> c = esperaArchivo;
            esperaArchivo = null;
            if (c != null) c.onReceiveValue(archivosElegidos(r.getResultCode(), r.getData()));
        });
        ui(() -> {
            marco = new FrameLayout(getActivity());
            marco.setBackgroundColor(Color.WHITE);
            marco.setVisibility(View.INVISIBLE);
            // La interfaz ya deja libre la barra de estado: la página no tiene que volver a restarla
            marco.setOnApplyWindowInsetsListener((v, i) -> i.consumeSystemWindowInsets());
            ((ViewGroup) getBridge().getWebView().getParent()).addView(marco, new ViewGroup.MarginLayoutParams(1, 1));
        });
    }

    private void ui(Runnable r) {
        getActivity().runOnUiThread(r);
    }

    private interface Tarea {
        void hacer(Pestana p) throws Exception;
    }

    /** Hace algo con la pestaña indicada y responde siempre */
    private void con(PluginCall call, Tarea t) {
        ui(() -> {
            try {
                Pestana p = pestanas.get(call.getString("id", ""));
                if (p != null) t.hacer(p);
                call.resolve();
            } catch (Throwable e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    /* ---------- Pestañas ---------- */

    @PluginMethod
    public void activar(PluginCall call) {
        ui(() -> {
            try {
                String id = call.getString("id", "");
                String url = call.getString("url", "");
                Pestana p = pestanas.get(id);
                if (p == null) {
                    p = new Pestana();
                    p.id = id;
                    p.url = url;
                    p.escritorio = Boolean.TRUE.equals(call.getBoolean("escritorio", false));
                    pestanas.put(id, p);
                }
                if (p.w == null) revivir(p);
                mostrar(p);
                contar(p);
                call.resolve();
            } catch (Throwable e) {
                call.reject("No se pudo abrir la página: " + e.getMessage());
            }
        });
    }

    private void revivir(Pestana p) {
        crear(p);
        Bundle b = p.guardado;
        p.guardado = null;
        if (b != null && p.w.restoreState(b) != null) return;
        if (!p.url.isEmpty()) ir(p, p.url);
    }

    private void mostrar(Pestana p) {
        if (activa != null && activa != p && activa.w != null) {
            activa.w.setVisibility(View.GONE);
            activa.w.onPause();
        }
        activa = p;
        p.uso = System.nanoTime();
        p.w.setVisibility(View.VISIBLE);
        p.w.onResume();
        aliviar();
    }

    /** Saca de memoria la página que hace más que no se usa, guardando su recorrido */
    private void aliviar() {
        while (true) {
            Pestana vieja = null;
            int vivas = 0;
            for (Pestana p : pestanas.values()) {
                if (p.w == null) continue;
                vivas++;
                if (p != activa && (vieja == null || p.uso < vieja.uso)) vieja = p;
            }
            if (vivas <= VIVAS || vieja == null) return;
            Bundle b = new Bundle();
            vieja.w.saveState(b);
            vieja.guardado = b;
            destruir(vieja);
        }
    }

    private void destruir(Pestana p) {
        WebView w = p.w;
        p.w = null;
        p.guion = null;
        if (w == null) return;
        marco.removeView(w);
        w.stopLoading();
        w.destroy();
    }

    private void ir(Pestana p, String url) {
        if (!esWeb(url)) return;
        p.fallo = false;
        p.pedida = url;
        p.w.loadUrl(url);
    }

    private static boolean esWeb(String url) {
        return url != null && url.matches("(?i)https?://.+");
    }

    @PluginMethod
    public void cargar(PluginCall call) {
        con(call, p -> {
            p.url = call.getString("url", "");
            if (p.w == null) crear(p);
            p.guardado = null;
            ir(p, p.url);
        });
    }

    @PluginMethod
    public void cerrar(PluginCall call) {
        con(call, p -> {
            pestanas.remove(p.id);
            if (activa == p) {
                salirCompleta();
                activa = null;
            }
            destruir(p);
        });
    }

    @PluginMethod
    public void atras(PluginCall call) {
        ui(() -> {
            JSObject r = new JSObject();
            Pestana p = pestanas.get(call.getString("id", ""));
            boolean hecho = true;
            if (completa != null) salirCompleta();
            else if (p != null && p.w != null && p.w.canGoBack()) p.w.goBack();
            else hecho = false;
            r.put("hecho", hecho);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void adelante(PluginCall call) {
        con(call, p -> {
            if (p.w != null && p.w.canGoForward()) p.w.goForward();
        });
    }

    @PluginMethod
    public void recargar(PluginCall call) {
        con(call, p -> {
            if (p.w == null) {
                revivir(p);
                if (p == activa) mostrar(p);
            } else if (!p.fallo && esWeb(p.w.getUrl())) {
                p.w.reload();
            } else {
                ir(p, p.pedida.isEmpty() ? p.url : p.pedida);
            }
        });
    }

    @PluginMethod
    public void detener(PluginCall call) {
        con(call, p -> {
            if (p.w != null) p.w.stopLoading();
        });
    }

    /** Ubica la página en el hueco de la interfaz. Las medidas llegan en unidades de la interfaz. */
    @PluginMethod
    public void ubicar(PluginCall call) {
        ui(() -> {
            View base = getBridge().getWebView();
            float ancho = call.getFloat("total", 1f);
            float k = base.getWidth() > 0 && ancho > 0 ? base.getWidth() / ancho : getContext().getResources().getDisplayMetrics().density;
            ViewGroup.MarginLayoutParams m = (ViewGroup.MarginLayoutParams) marco.getLayoutParams();
            m.leftMargin = base.getLeft() + Math.round(call.getFloat("x", 0f) * k);
            m.topMargin = base.getTop() + Math.round(call.getFloat("y", 0f) * k);
            m.width = Math.max(1, Math.round(call.getFloat("ancho", 0f) * k));
            m.height = Math.max(1, Math.round(call.getFloat("alto", 0f) * k));
            marco.setLayoutParams(m);
            boolean ver = Boolean.TRUE.equals(call.getBoolean("visible", false));
            marco.setVisibility(ver ? View.VISIBLE : View.INVISIBLE);
            if (ver && activa != null && activa.w != null && Boolean.TRUE.equals(call.getBoolean("foco", false))) activa.w.requestFocus();
            call.resolve();
        });
    }

    /* ---------- La página ---------- */

    @SuppressWarnings("SetJavaScriptEnabled")
    private void crear(Pestana p) {
        WebView w = new WebView(getActivity());
        p.w = w;
        w.setVisibility(View.GONE);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setUseWideViewPort(true);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, terceros);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA)) p.datosAgente = WebSettingsCompat.getUserAgentMetadata(s);
        w.addJavascriptInterface(new Receptor(), "BaqueanoDescarga");
        w.setWebViewClient(new Cliente(p));
        w.setWebChromeClient(new Cromo(p));
        w.setDownloadListener((url, agente, disposicion, mime, largo) -> confirmarDescarga(p, url, disposicion, mime, largo));
        w.setOnLongClickListener(v -> menuLargo(p));
        w.setFindListener((actual, total, listo) -> {
            if (!listo) return;
            JSObject o = new JSObject();
            o.put("actual", total == 0 ? 0 : actual + 1);
            o.put("total", total);
            notifyListeners("hallados", o);
        });
        aplicarModo(p);
        marco.addView(w, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    /** Versión de teléfono o de computadora: cambia cómo se presenta el navegador y el ancho de la página */
    private void aplicarModo(Pestana p) {
        WebSettings s = p.w.getSettings();
        String base = WebSettings.getDefaultUserAgent(getContext());
        Matcher m = Pattern.compile("Chrome/[0-9.]+").matcher(base);
        String chrome = m.find() ? m.group() : "Chrome/140.0.0.0";
        s.setUserAgentString(p.escritorio
            ? "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) " + chrome + " Safari/537.36 Baqueano/1.0"
            : base.replace("; wv", "").replace(" Version/4.0", "") + " Baqueano/1.0");
        s.setLoadWithOverviewMode(p.escritorio);
        if (p.datosAgente != null) {
            WebSettingsCompat.setUserAgentMetadata(s, p.escritorio
                ? new UserAgentMetadata.Builder(p.datosAgente).setMobile(false).setPlatform("Linux").setPlatformVersion("").setModel("").build()
                : p.datosAgente);
        }
        if (p.guion != null) {
            p.guion.remove();
            p.guion = null;
        }
        if (p.escritorio && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            p.guion = WebViewCompat.addDocumentStartJavaScript(p.w, ANCHO_PC, Collections.singleton("*"));
        }
    }

    @PluginMethod
    public void escritorio(PluginCall call) {
        con(call, p -> {
            p.escritorio = Boolean.TRUE.equals(call.getBoolean("si", false));
            if (p.w == null) return;
            String url = p.w.getUrl();
            aplicarModo(p);
            // Se vuelve a pedir la dirección entera: "recargar" conservaría el zoom de la otra versión
            if (esWeb(url)) ir(p, url);
        });
    }

    private void contar(Pestana p) {
        if (p.w == null) return;
        JSObject o = new JSObject();
        String u = p.w.getUrl();
        if (esWeb(u)) p.url = u;
        o.put("id", p.id);
        o.put("url", p.url);
        o.put("titulo", p.w.getTitle() == null ? "" : p.w.getTitle());
        o.put("progreso", p.w.getProgress());
        o.put("atras", p.w.canGoBack());
        o.put("adelante", p.w.canGoForward());
        notifyListeners("estado", o);
    }

    private void falla(Pestana p, String url, String tipo, String texto) {
        p.fallo = true;
        JSObject o = new JSObject();
        o.put("id", p.id);
        o.put("url", url);
        o.put("tipo", tipo);
        o.put("texto", texto);
        notifyListeners("falla", o);
    }

    private class Cliente extends WebViewClient {
        private final Pestana p;

        Cliente(Pestana p) {
            this.p = p;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest q) {
            String url = q.getUrl().toString();
            if (esWeb(url)) {
                if (q.isForMainFrame()) p.pedida = url;
                return false;
            }
            if (url.startsWith("about:") || url.startsWith("blob:") || url.startsWith("data:")) return false;
            if (q.isForMainFrame() && q.hasGesture()) otraApp(p, url);
            return true;
        }

        @Override
        public void onPageStarted(WebView v, String url, Bitmap icono) {
            p.fallo = false;
            if (esWeb(url)) p.pedida = url;
            JSObject o = new JSObject();
            o.put("id", p.id);
            notifyListeners("empieza", o);
            contar(p);
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            contar(p);
        }

        @Override
        public void doUpdateVisitedHistory(WebView v, String url, boolean recarga) {
            contar(p);
            if (recarga || p.fallo || !esWeb(url)) return;
            JSObject o = new JSObject();
            o.put("id", p.id);
            o.put("url", url);
            notifyListeners("visita", o);
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest q, WebResourceError e) {
            if (!q.isForMainFrame()) return;
            int c = e.getErrorCode();
            falla(p, q.getUrl().toString(), c == ERROR_HOST_LOOKUP ? "nombre" : c == ERROR_CONNECT || c == ERROR_TIMEOUT || c == ERROR_IO ? "conexion" : "otro", String.valueOf(e.getDescription()));
        }

        /** Un certificado que no es válido nunca se acepta */
        @Override
        public void onReceivedSslError(WebView v, SslErrorHandler h, SslError e) {
            h.cancel();
            if (e.getUrl() != null && (e.getUrl().equals(p.pedida) || e.getUrl().equals(v.getUrl()))) falla(p, e.getUrl(), "certificado", "");
        }

        /** Si una página se queda sin memoria se cierra solo ella, no el navegador */
        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            if (p.w == v) {
                if (activa == p) salirCompleta();
                p.guardado = null;
                p.w = null;
                p.guion = null;
                marco.removeView(v);
                v.destroy();
                falla(p, p.url, "memoria", "");
            }
            return true;
        }
    }

    private class Cromo extends WebChromeClient {
        private final Pestana p;

        Cromo(Pestana p) {
            this.p = p;
        }

        @Override
        public void onProgressChanged(WebView v, int n) {
            contar(p);
        }

        @Override
        public void onReceivedTitle(WebView v, String t) {
            contar(p);
        }

        @Override
        public boolean onCreateWindow(WebView v, boolean dialogo, boolean gesto, Message m) {
            if (!gesto) {
                aviso("Se bloqueó una ventana emergente");
                return false;
            }
            Pestana n = new Pestana();
            n.id = "n" + System.currentTimeMillis() + "-" + (++contador);
            n.escritorio = p.escritorio;
            n.emergente = true;
            pestanas.put(n.id, n);
            crear(n);
            JSObject o = new JSObject();
            o.put("id", n.id);
            o.put("padre", p.id);
            o.put("escritorio", n.escritorio);
            notifyListeners("ventana", o);
            ((WebView.WebViewTransport) m.obj).setWebView(n.w);
            m.sendToTarget();
            return true;
        }

        @Override
        public void onCloseWindow(WebView v) {
            cerrada(p);
        }

        @Override
        public void onShowCustomView(View v, CustomViewCallback c) {
            if (completa != null) {
                c.onCustomViewHidden();
                return;
            }
            alCerrarCompleta = c;
            completa = new FrameLayout(getActivity());
            completa.setBackgroundColor(Color.BLACK);
            completa.addView(v, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            ViewGroup raiz = (ViewGroup) getActivity().getWindow().getDecorView();
            raiz.addView(completa, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            barras(false);
            getActivity().setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR);
        }

        @Override
        public void onHideCustomView() {
            salirCompleta();
        }

        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> c, FileChooserParams f) {
            if (esperaArchivo != null) esperaArchivo.onReceiveValue(null);
            esperaArchivo = c;
            try {
                Intent i = f.createIntent();
                if (f.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                elegirArchivo.launch(i);
            } catch (Throwable t) {
                esperaArchivo = null;
                aviso("No hay una app para elegir archivos");
                return false;
            }
            return true;
        }

        @Override
        public void onPermissionRequest(PermissionRequest r) {
            r.deny();
            for (String q : r.getResources()) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(q) || PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(q)) {
                    ui(() -> aviso("Este navegador no da acceso a la cámara ni al micrófono"));
                    return;
                }
            }
        }
    }

    private Uri[] archivosElegidos(int codigo, Intent d) {
        if (codigo != android.app.Activity.RESULT_OK || d == null) return null;
        ClipData varios = d.getClipData();
        if (varios != null && varios.getItemCount() > 0) {
            Uri[] l = new Uri[varios.getItemCount()];
            for (int i = 0; i < l.length; i++) l[i] = varios.getItemAt(i).getUri();
            return l;
        }
        return d.getData() == null ? null : new Uri[] { d.getData() };
    }

    private void cerrada(Pestana p) {
        JSObject o = new JSObject();
        o.put("id", p.id);
        notifyListeners("cerrada", o);
    }

    private void salirCompleta() {
        if (completa == null) return;
        completa.removeAllViews();
        ((ViewGroup) completa.getParent()).removeView(completa);
        completa = null;
        barras(true);
        getActivity().setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        WebChromeClient.CustomViewCallback c = alCerrarCompleta;
        alCerrarCompleta = null;
        if (c != null) c.onCustomViewHidden();
    }

    @SuppressWarnings("deprecation")
    private void barras(boolean ver) {
        View d = getActivity().getWindow().getDecorView();
        int f = View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
        d.setSystemUiVisibility(ver ? d.getSystemUiVisibility() & ~f : d.getSystemUiVisibility() | f);
    }

    /* ---------- Mantener apretado: las opciones del clic derecho ---------- */

    private boolean menuLargo(Pestana p) {
        WebView.HitTestResult r = p.w.getHitTestResult();
        int t = r == null ? WebView.HitTestResult.UNKNOWN_TYPE : r.getType();
        String dato = r == null ? null : r.getExtra();
        if (t == WebView.HitTestResult.EMAIL_TYPE || t == WebView.HitTestResult.PHONE_TYPE) {
            String u = (t == WebView.HitTestResult.EMAIL_TYPE ? "mailto:" : "tel:") + dato;
            opciones(dato, new String[] { "Abrir", "Copiar" }, new Runnable[] { () -> lanzar(p, u), () -> alPortapapeles(dato) });
            return true;
        }
        boolean imagen = t == WebView.HitTestResult.IMAGE_TYPE || t == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE;
        if (!imagen && t != WebView.HitTestResult.SRC_ANCHOR_TYPE) return false;   // texto: Android ofrece seleccionar y copiar
        // Android entrega el enlace por separado cuando lo apretado es una imagen que enlaza a otra página
        Handler h = new Handler(Looper.getMainLooper(), m -> {
            String enlace = t == WebView.HitTestResult.IMAGE_TYPE ? null : m.getData().getString("url");
            if (enlace == null && t == WebView.HitTestResult.SRC_ANCHOR_TYPE) enlace = dato;
            menuDe(p, enlace, imagen ? dato : null);
            return true;
        });
        p.w.requestFocusNodeHref(h.obtainMessage());
        return true;
    }

    private void menuDe(Pestana p, String enlace, String imagen) {
        List<String> n = new ArrayList<>();
        List<Runnable> a = new ArrayList<>();
        if (esWeb(enlace)) {
            n.add("Abrir en una pestaña nueva");
            a.add(() -> pedirPestana(p, enlace, false));
            n.add("Abrir en segundo plano");
            a.add(() -> pedirPestana(p, enlace, true));
            n.add("Descargar el enlace");
            a.add(() -> descargar(p, enlace, null, null));
        }
        if (enlace != null) {
            n.add("Copiar el enlace");
            a.add(() -> alPortapapeles(enlace));
            n.add("Compartir el enlace");
            a.add(() -> enviar(enlace));
        }
        if (imagen != null) {
            n.add("Descargar la imagen");
            a.add(() -> descargar(p, imagen, null, null));
            if (esWeb(imagen)) {
                n.add("Ver la imagen en otra pestaña");
                a.add(() -> pedirPestana(p, imagen, false));
                n.add("Copiar la dirección de la imagen");
                a.add(() -> alPortapapeles(imagen));
            }
        }
        if (n.isEmpty()) return;
        String titulo = enlace != null ? enlace : esWeb(imagen) ? imagen : "Imagen";
        opciones(titulo, n.toArray(new String[0]), a.toArray(new Runnable[0]));
    }

    private void opciones(String titulo, String[] nombres, Runnable[] acciones) {
        if (getActivity().isFinishing()) return;
        String t = titulo == null ? "" : titulo.length() > 90 ? titulo.substring(0, 90) + "…" : titulo;
        new AlertDialog.Builder(getActivity()).setTitle(t).setItems(nombres, (d, i) -> acciones[i].run()).show();
    }

    private void pedirPestana(Pestana p, String url, boolean fondo) {
        JSObject o = new JSObject();
        o.put("url", url);
        o.put("padre", p.id);
        o.put("fondo", fondo);
        o.put("escritorio", p.escritorio);
        notifyListeners("pestana", o);
        if (fondo) aviso("Abierta en segundo plano");
    }

    /* ---------- Descargas ---------- */

    private void confirmarDescarga(Pestana p, String url, String disposicion, String mime, long largo) {
        String peso = largo > 0 ? String.format("%.1f MB", largo / 1048576f) : "tamaño desconocido";
        boolean vacia = p.emergente && !esWeb(p.w == null ? null : p.w.getUrl());
        new AlertDialog.Builder(getActivity())
            .setTitle("¿Descargar este archivo?")
            .setMessage(nombreDe(url, disposicion, mime) + "\n" + (url.startsWith("blob:") || url.startsWith("data:") ? "Generado por la página" : peso + " · " + Uri.parse(url).getHost()))
            .setPositiveButton("Descargar", (d, i) -> descargar(p, url, disposicion, mime))
            .setNegativeButton("Cancelar", null)
            .setOnDismissListener(d -> {
                if (vacia && !url.startsWith("blob:")) cerrada(p);   // la pestaña solo se había abierto para descargar
            })
            .show();
    }

    private static String nombreDe(String url, String disposicion, String mime) {
        String n = null;
        if (disposicion != null) {
            Matcher m = Pattern.compile("(?i)filename\\*\\s*=\\s*UTF-8''([^;\\s]+)").matcher(disposicion);
            if (m.find()) n = Uri.decode(m.group(1));
        }
        if (n == null) {
            if (url.startsWith("data:") || url.startsWith("blob:")) {
                String e = mime == null ? null : MimeTypeMap.getSingleton().getExtensionFromMimeType(mime);
                n = "archivo-" + System.currentTimeMillis() + (e == null ? "" : "." + e);
            } else {
                n = URLUtil.guessFileName(url, disposicion, mime);
            }
        }
        n = n.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        return n.isEmpty() || n.startsWith(".") ? "descarga" + n : n;
    }

    private void descargar(Pestana p, String url, String disposicion, String mime) {
        try {
            if (url.startsWith("data:")) {
                int c = url.indexOf(',');
                String cab = url.substring(5, c);
                String tipo = cab.split(";")[0];
                byte[] b = cab.contains(";base64") ? Base64.decode(Uri.decode(url.substring(c + 1)), Base64.DEFAULT) : Uri.decode(url.substring(c + 1)).getBytes(StandardCharsets.UTF_8);
                guardarBytes(nombreDe(url, disposicion, tipo), tipo, b);
                return;
            }
            if (url.startsWith("blob:")) {
                pedirBlob(p, url, mime);
                return;
            }
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            String cookies = CookieManager.getInstance().getCookie(url);
            if (cookies != null) r.addRequestHeader("Cookie", cookies);
            if (p.w != null) {
                r.addRequestHeader("User-Agent", p.w.getSettings().getUserAgentString());
                if (esWeb(p.w.getUrl())) r.addRequestHeader("Referer", p.w.getUrl());
            }
            String nombre = nombreDe(url, disposicion, mime);
            if (mime != null && !mime.isEmpty()) r.setMimeType(mime);
            r.setTitle(nombre);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, nombre);
            ((DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(r);
            aviso("Descargando " + nombre);
        } catch (Throwable t) {
            aviso("No se pudo descargar");
        }
    }

    /** Archivos que arma la propia página: ella misma tiene que entregarlos, con una clave de un solo uso */
    private void pedirBlob(Pestana p, String url, String mime) {
        if (p.w == null) return;
        String clave = UUID.randomUUID().toString();
        pendientes.put(clave, nombreDe(url, null, mime));
        String u = JSONObject.quote(url), k = JSONObject.quote(clave);
        p.w.evaluateJavascript(
            "(function(){var u=" + u + ",k=" + k + ",n='';document.querySelectorAll('a[download]').forEach(function(a){if(a.href===u)n=a.download});" +
            "function mal(){BaqueanoDescarga.recibir(k,'','','')}" +
            "fetch(u).then(function(r){return r.blob()}).then(function(b){if(b.size>62914560)return mal();var f=new FileReader();" +
            "f.onload=function(){BaqueanoDescarga.recibir(k,n,b.type,String(f.result).split(',')[1]||'')};f.onerror=mal;f.readAsDataURL(b)}).catch(mal)})()",
            null
        );
    }

    private class Receptor {
        @JavascriptInterface
        public void recibir(String clave, String nombre, String tipo, String datos) {
            ui(() -> {
                String previsto = pendientes.remove(clave);
                if (previsto == null) return;   // nadie pidió esta descarga
                if (datos == null || datos.isEmpty()) {
                    aviso("La página no entregó el archivo");
                    return;
                }
                try {
                    guardarBytes(nombre == null || nombre.isEmpty() ? previsto : nombreDe("", "filename*=UTF-8''" + Uri.encode(nombre), tipo), tipo, Base64.decode(datos, Base64.DEFAULT));
                } catch (Throwable t) {
                    aviso("No se pudo guardar el archivo");
                }
            });
        }
    }

    private void guardarBytes(String nombre, String tipo, byte[] b) throws Exception {
        if (Build.VERSION.SDK_INT < 29) {
            aviso("Este tipo de archivo necesita Android 10 o posterior");
            return;
        }
        ContentValues v = new ContentValues();
        v.put("_display_name", nombre);
        if (tipo != null && tipo.contains("/")) v.put("mime_type", tipo);
        v.put("relative_path", Environment.DIRECTORY_DOWNLOADS);
        Uri u = getContext().getContentResolver().insert(Uri.parse("content://media/external/downloads"), v);
        try (OutputStream o = getContext().getContentResolver().openOutputStream(u)) {
            o.write(b);
        }
        aviso("Guardado en Descargas: " + nombre);
    }

    @PluginMethod
    public void descargas(PluginCall call) {
        try {
            getActivity().startActivity(new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS));
            call.resolve();
        } catch (Throwable t) {
            call.reject("Los archivos están en la carpeta Descargas del teléfono");
        }
    }

    /* ---------- Otras apps, copiar y compartir ---------- */

    private void otraApp(Pestana p, String url) {
        new AlertDialog.Builder(getActivity())
            .setTitle("¿Abrir otra aplicación?")
            .setMessage("La página quiere salir del navegador.")
            .setPositiveButton("Abrir", (d, i) -> lanzar(p, url))
            .setNegativeButton("Quedarme acá", null)
            .show();
    }

    private void lanzar(Pestana p, String url) {
        String alternativa = null;
        try {
            Intent i;
            if (url.startsWith("intent:")) {
                i = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
                alternativa = i.getStringExtra("browser_fallback_url");
                // La página no puede elegir una pantalla interna de otra app
                i.setComponent(null);
                i.setSelector(null);
                i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            } else {
                i = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            }
            i.addCategory(Intent.CATEGORY_BROWSABLE);
            getActivity().startActivity(i);
        } catch (Throwable t) {
            if (esWeb(alternativa) && p.w != null) ir(p, alternativa);
            else aviso("No tenés una app para abrir eso");
        }
    }

    private void alPortapapeles(String t) {
        ((ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("enlace", t));
        aviso("Copiado");
    }

    private void enviar(String t) {
        Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, t);
        getActivity().startActivity(Intent.createChooser(i, "Compartir"));
    }

    private void aviso(String t) {
        Toast.makeText(getContext(), t, Toast.LENGTH_SHORT).show();
    }

    @PluginMethod
    public void avisar(PluginCall call) {
        ui(() -> aviso(call.getString("texto", "")));
        call.resolve();
    }

    @PluginMethod
    public void compartir(PluginCall call) {
        ui(() -> enviar(call.getString("texto", "")));
        call.resolve();
    }

    @PluginMethod
    public void copiar(PluginCall call) {
        ui(() -> alPortapapeles(call.getString("texto", "")));
        call.resolve();
    }

    /* ---------- Buscar en la página ---------- */

    @PluginMethod
    public void buscar(PluginCall call) {
        con(call, p -> {
            if (p.w == null) return;
            String t = call.getString("texto", "");
            int paso = call.getInt("paso", 0);
            if (t.isEmpty()) p.w.clearMatches();
            else if (paso == 0) p.w.findAllAsync(t);
            else p.w.findNext(paso > 0);
        });
    }

    /* ---------- Datos ---------- */

    @PluginMethod
    public void ajustar(PluginCall call) {
        ui(() -> {
            terceros = Boolean.TRUE.equals(call.getBoolean("terceros", false));
            for (Pestana p : pestanas.values()) if (p.w != null) CookieManager.getInstance().setAcceptThirdPartyCookies(p.w, terceros);
            call.resolve();
        });
    }

    @PluginMethod
    public void borrar(PluginCall call) {
        ui(() -> {
            if (Boolean.TRUE.equals(call.getBoolean("cookies", false))) {
                CookieManager.getInstance().removeAllCookies(null);
                CookieManager.getInstance().flush();
            }
            if (Boolean.TRUE.equals(call.getBoolean("sitios", false))) WebStorage.getInstance().deleteAllData();
            if (Boolean.TRUE.equals(call.getBoolean("cache", false))) getBridge().getWebView().clearCache(true);
            if (Boolean.TRUE.equals(call.getBoolean("recorrido", false))) {
                for (Pestana p : pestanas.values()) {
                    p.guardado = null;
                    if (p.w != null) p.w.clearHistory();
                }
            }
            call.resolve();
        });
    }

    private File archivo(PluginCall call) {
        return new File(getContext().getFilesDir(), "nav-" + call.getString("clave", "").replaceAll("[^a-z]", "") + ".json");
    }

    @PluginMethod
    public void guardar(PluginCall call) {
        try {
            File f = archivo(call), t = new File(f.getPath() + ".tmp");
            try (FileOutputStream o = new FileOutputStream(t)) {
                o.write(call.getString("valor", "").getBytes(StandardCharsets.UTF_8));
                o.getFD().sync();
            }
            if (!t.renameTo(f)) throw new Exception("no se pudo reemplazar");
            call.resolve();
        } catch (Throwable e) {
            call.reject("No se pudo guardar: " + e.getMessage());
        }
    }

    @PluginMethod
    public void leer(PluginCall call) {
        JSObject r = new JSObject();
        String v = "";
        File f = archivo(call);
        if (f.exists()) {
            try (InputStream i = new FileInputStream(f)) {
                ByteArrayOutputStream o = new ByteArrayOutputStream();
                byte[] b = new byte[16384];
                for (int n; (n = i.read(b)) > 0;) o.write(b, 0, n);
                v = new String(o.toByteArray(), StandardCharsets.UTF_8);
            } catch (Throwable e) {
                v = "";
            }
        }
        r.put("valor", v);
        call.resolve(r);
    }

    /* ---------- Enlaces que llegan desde otras apps ---------- */

    private static String enlaceDe(Intent i) {
        if (i == null || !Intent.ACTION_VIEW.equals(i.getAction()) || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return "";
        String u = i.getDataString();
        return esWeb(u) ? u : "";
    }

    @PluginMethod
    public void inicial(PluginCall call) {
        JSObject r = new JSObject();
        Intent i = getActivity().getIntent();
        String u = enlaceDe(i);
        if (!u.isEmpty()) i.setAction(Intent.ACTION_MAIN);   // se entrega una sola vez
        r.put("url", u);
        call.resolve(r);
    }

    @Override
    protected void handleOnNewIntent(Intent i) {
        String u = enlaceDe(i);
        if (u.isEmpty()) return;
        JSObject o = new JSObject();
        o.put("url", u);
        notifyListeners("abrir", o);
    }

    @PluginMethod
    public void predeterminado(PluginCall call) {
        try {
            getActivity().startActivity(new Intent("android.settings.MANAGE_DEFAULT_APPS_SETTINGS"));
            call.resolve();
        } catch (Throwable t) {
            call.reject("Buscalo en los ajustes del teléfono: Aplicaciones predeterminadas");
        }
    }

    @Override
    protected void handleOnPause() {
        if (activa != null && activa.w != null) activa.w.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void handleOnResume() {
        if (activa != null && activa.w != null) activa.w.onResume();
    }

    @Override
    protected void handleOnDestroy() {
        for (Pestana p : pestanas.values()) if (p.w != null) p.w.destroy();
        pestanas.clear();
        activa = null;
    }
}
