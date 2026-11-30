import React, {useState} from 'react';
import {Divider, Icon, Searchfield, Text} from '@momentum-design/components/dist/react';
import {AgentStateMenuProps} from './granular-agent-state.types';
import {granularAgentStateLabels} from './constant';

const AgentStateMenu: React.FunctionComponent<AgentStateMenuProps> = ({
  idleCodes,
  isMultiChannel,
  isSettingAgentState,
  onSetAvailable,
  onSetIdle,
  onManageChannels,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const query = searchQuery.trim().toLowerCase();
  const isSearching = query.length > 0;
  const filteredIdleCodes = idleCodes.filter((code) => code.name.toLowerCase().includes(query));

  return (
    <div className="granular-state-menu" role="menu" data-testid="granular-state-menu">
      <Searchfield
        className="granular-state-search"
        placeholder={granularAgentStateLabels.search}
        dataAriaLabel={granularAgentStateLabels.search}
        value={searchQuery}
        onInput={(event) => setSearchQuery(event.target.value)}
        data-testid="granular-state-search"
      />
      {!isSearching && (
        <button
          type="button"
          role="menuitem"
          className="granular-state-menu-item granular-state-set-available"
          disabled={isSettingAgentState}
          onClick={onSetAvailable}
          data-testid="granular-state-set-available"
        >
          <Icon name="active-presence-small-filled" className="granular-state-available-icon" title="" />
          <Text tagname="span" type="body-large-regular">
            {isMultiChannel ? granularAgentStateLabels.setAvailableAllChannels : granularAgentStateLabels.available}
          </Text>
        </button>
      )}
      {!isSearching && isMultiChannel && (
        <>
          <button
            type="button"
            role="menuitem"
            className="granular-state-menu-item granular-state-manage-channels"
            disabled={isSettingAgentState}
            onClick={onManageChannels}
            data-testid="granular-state-manage-channels"
          >
            <Text tagname="span" type="body-large-regular">
              {granularAgentStateLabels.manageChannelAvailability}
            </Text>
            <Icon name="arrow-right-bold" title="" />
          </button>
          <Divider />
          <Text tagname="span" type="body-large-bold" className="granular-state-menu-heading">
            {granularAgentStateLabels.setIdleAllChannels}
          </Text>
          <Text tagname="span" type="body-large-regular" className="granular-state-menu-subheading">
            {granularAgentStateLabels.selectReason}
          </Text>
        </>
      )}
      <div className="granular-state-idle-list" data-testid="granular-state-idle-list">
        {filteredIdleCodes.map((code) => (
          <button
            key={code.id}
            type="button"
            role="menuitem"
            className="granular-state-menu-item"
            disabled={isSettingAgentState}
            onClick={() => onSetIdle(code)}
            data-testid={`granular-state-idle-code-${code.id}`}
          >
            <Icon name="recents-presence-filled" className="granular-state-idle-icon" title="" />
            <Text tagname="span" type="body-large-regular">
              {code.name}
            </Text>
          </button>
        ))}
        {isSearching && filteredIdleCodes.length === 0 && (
          <Text tagname="span" type="body-large-regular" className="granular-state-no-match">
            {granularAgentStateLabels.noMatchFound}
          </Text>
        )}
      </div>
    </div>
  );
};

export default AgentStateMenu;
