import React, { useState, useEffect } from "react";
import Mustache from "mustache";
import qs from "qs";

import Options from "./components/Options";
import Tags from "./components/Tags";
import Script from "./components/Script";
import InfoText from "./components/InfoText";

import { fetchVersions, fetchVersionConfig, fetchTemplates } from "./api/github";
import { prepareTemplate } from "./template";

function App() {
  const [versions, setVersions] = useState();
  const [versionConfig, setVersionConfig] = useState();
  const [templates, setTemplates] = useState();

  const [selectedVersion, setSelectedVersion] = useState();
  const [selectedDevice, setSelectedDevice] = useState();
  const [selectedTemplate, setSelectedTemplate] = useState();
  const [templateResult, setTemplateResult] = useState();

  const [tagValues, setTagValues] = useState({});

  const { devices, loadPartial } = versionConfig || {};
  const params = qs.parse(window.location.search.replace("?", ""));

  // Fetch versions
  useEffect(() => {
    asyncFunc();
    async function asyncFunc() {
      const versions = await fetchVersions();
      setVersions(versions);
      // Always select the latest version (ignore URL param)
      setSelectedVersion(versions[0]);
    }
  }, []);

  // Fetch devices and partials from the same version
  useEffect(() => {
    if (!selectedVersion) return;
    let ignore = false;
    loadVersionConfig();

    async function loadVersionConfig() {
      const config = await fetchVersionConfig(selectedVersion);
      if (ignore) return;
      const paramDevice = config.devices.find((d) => d.name === params.device);
      setVersionConfig(config);
      setSelectedDevice(paramDevice || config.devices[0]);
    }

    return () => {
      ignore = true;
    };
  }, [selectedVersion]);

  // Fetch templates for selected device and version
  useEffect(() => {
    if (!selectedVersion || !selectedDevice) return;
    let ignore = false;
    loadTemplates();

    async function loadTemplates() {
      const templates = await fetchTemplates(selectedVersion, selectedDevice);
      if (ignore) return;
      const paramTemplate = templates.filter(
        (t) => t.name === params.template
      )[0];
      setTemplates(templates);
      setSelectedTemplate(paramTemplate || templates[0]);
    }

    return () => {
      ignore = true;
    };
  }, [selectedVersion, selectedDevice]);

  useEffect(() => {
    if (!selectedTemplate || !loadPartial) return;
    let ignore = false;
    prepareTemplate(selectedTemplate.content, loadPartial).then(
      (result) => {
        if (!ignore) setTemplateResult({ template: selectedTemplate, ...result });
      },
      (error) => {
        if (!ignore) {
          setTemplateResult({ template: selectedTemplate, error: error.message });
        }
      }
    );
    return () => {
      ignore = true;
    };
  }, [selectedTemplate, loadPartial]);

  const { tags, partials, error } =
    (templateResult?.template === selectedTemplate && templateResult) || {};
  const templateReady = Boolean(tags);

  const onVersionSelected = (version) => {
    setSelectedVersion(version);
    setSelectedDevice();
    setSelectedTemplate();
    setVersionConfig();
    setTemplates();
    setQuery({ version });
  };

  const onDeviceSelected = (device) => {
    setSelectedDevice(device);
    setSelectedTemplate();
    setTemplates();
    setQuery({ version: selectedVersion, device: device.name });
  };

  const onTemplateSelected = (template) => {
    setSelectedTemplate(template);
    setTemplateResult();
    setQuery({
      version: selectedVersion,
      device: selectedDevice.name,
      template: template.name,
    });
  };

  const onTagChange = (key, value) => {
    setTagValues({ ...tagValues, [key]: value });
  };

  const onSubmit = (event) => {
    event.preventDefault();
    if (templateReady) downloadConfig(selectedTemplate, tagValues, partials);
  };

  return (
    <div className="vh-100-l flex flex-row-l flex-column f5">
      <div className="bg-near-white measure-l w-100 pa4 unselectable br b--light-gray">
        <form className="flex flex-column items-end" onSubmit={onSubmit}>
          <Options
            versions={versions}
            devices={devices}
            templates={templates}
            selectedVersion={selectedVersion}
            selectedDevice={selectedDevice}
            selectedTemplate={selectedTemplate}
            onVersionSelected={onVersionSelected}
            onDeviceSelected={onDeviceSelected}
            onTemplateSelected={onTemplateSelected}
          />
          <Tags tags={tags} tagValues={tagValues} onChange={onTagChange} />
          {error && <p role="alert">{error}</p>}
          {selectedTemplate && !templateReady && !error && (
            <p role="status">Preparing config…</p>
          )}
          {selectedVersion && selectedDevice && selectedTemplate && (
            <input
              type="submit"
              value="Download config"
              disabled={!templateReady}
              className="mt3 pa2 pointer"
            />
          )}
        </form>
        {selectedVersion && selectedDevice && selectedTemplate && <InfoText />}
      </div>
      <div className="w-100 h-100 overflow-y-scroll">
        {templateReady && (
          <Script
            template={selectedTemplate}
            tagValues={tagValues}
            partials={partials}
          />
        )}
      </div>
    </div>
  );
}

export default App;

function setQuery(params) {
  window.history.replaceState(
    null,
    null,
    window.location.pathname + "?" + qs.stringify(params)
  );
}

function downloadConfig(template, tags, partials) {
  if (!template || !tags) return null;

  const { name, content } = template;
  const fileName = name
    ? name.replace("nnnn", tags.nodenumber).replace(".tmpl", "")
    : "config.txt";
  const configText = Mustache.render(content, tags, partials);
  var blob = new Blob([configText], {
    type: "text/csv;charset=utf8;", // Why csv??
  });

  var element = document.createElement("a");
  document.body.appendChild(element);
  element.setAttribute("href", window.URL.createObjectURL(blob));
  element.setAttribute("download", fileName);
  element.style.display = "";
  element.click();
  document.body.removeChild(element);
}
